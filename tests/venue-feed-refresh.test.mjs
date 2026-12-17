import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../src/live-shell/app/01-user-agent.js", import.meta.url), "utf8");
const reconciliation = source.slice(source.indexOf("    const stableMediaSnapshots"), source.indexOf("    const markets = {"));

// Minimal DOM operations for exercising the production reconciler in Node.
class DomNode {
  constructor(name, attributes = {}, children = []) {
    this.nodeName = name;
    this.nodeType = name === "#text" ? 3 : 1;
    this.nodeValue = name === "#text" ? attributes : null;
    this.attrs = new Map(name === "#text" ? [] : Object.entries(attributes));
    this.childNodes = [];
    this.parentNode = null;
    children.forEach(child => this.insertBefore(child, null));
  }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  hasAttribute(name) { return this.attrs.has(name); }
  setAttribute(name, value) { this.attrs.set(name, value); }
  removeAttribute(name) { this.attrs.delete(name); }
  insertBefore(node, before) {
    node.remove();
    const index = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    assert.ok(index >= 0, "insertion target must belong to the parent");
    this.childNodes.splice(index, 0, node);
    node.parentNode = this;
  }
  remove() {
    if (this.parentNode) this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1);
    this.parentNode = null;
  }
  cloneNode(deep) {
    return new DomNode(this.nodeName, this.nodeType === 3 ? this.nodeValue : Object.fromEntries(this.attrs), deep ? this.childNodes.map(child => child.cloneNode(true)) : []);
  }
  isEqualNode(other) {
    return this.nodeName === other.nodeName && this.nodeValue === other.nodeValue &&
      this.attrs.size === other.attrs.size && [...this.attrs].every(([name, value]) => other.getAttribute(name) === value) &&
      this.childNodes.length === other.childNodes.length && this.childNodes.every((child, index) => child.isEqualNode(other.childNodes[index]));
  }
}

const text = value => new DomNode("#text", value);
const avatar = (id, url = `${id}.jpg`) => new DomNode("BUTTON", { "data-public-dancer-id": id }, [
  new DomNode("IMG", { src: url, srcset: `${url} 1x`, sizes: "32px", "data-image-state": "loading", loading: "lazy", style: "object-position: 50% 50%" }),
]);
const card = (id, { following = false, dancers = ["one", "two"], hours = "Open" } = {}) => new DomNode("ARTICLE", { "data-discovery-key": id }, [
  new DomNode("IMG", { src: `${id}-logo.svg`, "data-image-state": "loading" }),
  new DomNode("SPAN", {}, [text(hours)]),
  new DomNode("DIV", {}, dancers.map(id => avatar(id))),
  new DomNode("BUTTON", { "aria-pressed": String(following) }, [text(following ? "Following" : "Follow")]),
]);

function fixture() {
  const context = vm.createContext({});
  vm.runInContext(reconciliation, context);
  const results = new DomNode("DIV");
  return { results, render: (...cards) => context.syncStableMediaChildren(results, new DomNode("DIV", {}, cards)) };
}

test("ranking moves keep an activated mobile picture across the eager cutoff and replace genuine changes", () => {
  const { results, render } = fixture();
  function portrait(deferred, name = "one") {
    const prefix = deferred ? "data-grid-" : "";
    return new DomNode("ARTICLE", { "data-public-dancer-id": "dancer" }, [
      new DomNode("PICTURE", {}, [
        new DomNode("SOURCE", { [prefix + "srcset"]: name + "-mobile.jpg 320w" }),
        new DomNode("IMG", { [prefix + "src"]: name + ".jpg", [prefix + "srcset"]: name + ".jpg 640w",
          loading: deferred ? "lazy" : "eager", "data-image-state": "loading" }),
      ]),
    ]);
  }
  const parts = () => results.childNodes[0].childNodes[0].childNodes;
  const first = portrait(false);
  const original = first.childNodes[0].childNodes[1];
  let copies = 0;
  original.cloneNode = function (deep) { copies++; return DomNode.prototype.cloneNode.call(this, deep); };
  render(first);
  assert.equal(copies, 1);
  const [source, image] = parts();
  image.setAttribute("data-image-state", "ready");
  for (const deferred of [true, false, true]) {
    render(portrait(deferred));
    assert.equal(parts()[0], source);
    assert.equal(parts()[1], image);
    assert.equal(image.getAttribute("data-image-state"), "ready");
    assert.equal(image.getAttribute("src"), "one.jpg");
    assert.equal(image.hasAttribute("data-grid-src"), false);
    assert.equal(source.getAttribute("srcset"), "one-mobile.jpg 320w");
  }
  render(portrait(true, "two"));
  assert.notEqual(parts()[1], image);
  assert.equal(parts()[0].getAttribute("data-grid-srcset"), "two-mobile.jpg 320w");
  assert.equal(parts()[1].getAttribute("data-grid-src"), "two.jpg");
  render(portrait(false, "two"));
  assert.equal(parts()[0].getAttribute("srcset"), "two-mobile.jpg 320w");
  assert.equal(parts()[1].getAttribute("src"), "two.jpg");
  assert.equal(parts()[1].hasAttribute("data-grid-src"), false);
});

test("saved Follow updates preserve the card, focused button, loaded logo and loading portraits", () => {
  const { results, render } = fixture();
  render(card("club"), card("other"));
  const [club, other] = results.childNodes;
  const [logo, , lineup, follow] = club.childNodes;
  const [one, two] = lineup.childNodes;
  logo.setAttribute("data-image-state", "ready");
  logo.setAttribute("style", "width: 90px");
  one.childNodes[0].setAttribute("data-image-state", "ready");
  two.childNodes[0].setAttribute("loading", "eager");

  render(card("club", { following: true }), card("other"));
  assert.equal(results.childNodes[0], club);
  assert.equal(results.childNodes[1], other);
  assert.equal(club.childNodes[0], logo);
  assert.equal(logo.getAttribute("style"), "width: 90px");
  assert.equal(logo.getAttribute("data-image-state"), "ready");
  assert.equal(club.childNodes[3], follow, "a focused Follow button stays mounted");
  assert.equal(follow.getAttribute("aria-pressed"), "true");
  assert.equal(follow.childNodes[0].nodeValue, "Following");
  assert.equal(lineup.childNodes[0], one);
  assert.equal(one.childNodes[0].getAttribute("data-image-state"), "ready");
  assert.equal(lineup.childNodes[1], two);
  assert.equal(two.childNodes[0].getAttribute("loading"), "eager", "an in-flight image is not restarted");
});

for (const detail of [false, true]) test(`Samsung club ${detail ? "profile" : "card"} retains artwork and controls through Follow and Unfollow`, () => {
  const { results, render } = fixture();
  const show = following => {
    const club = card("club", { following });
    if (detail) club.removeAttribute("data-discovery-key");
    render(detail ? new DomNode("DIV", { "data-stable-media-key": "venue-detail:club" }, [club]) : club);
  };
  show(false);
  const club = detail ? results.childNodes[0].childNodes[0] : results.childNodes[0];
  const [logo, , lineup, follow] = club.childNodes;
  logo.setAttribute("data-image-state", "ready");
  logo.setAttribute("style", "width: 90px");
  // club-logos.js adds these after the initial markup has been recorded.
  const surface = new DomNode("CANVAS", { class: "club-brand-surface" });
  const circle = new DomNode("CANVAS", { class: "club-circle-fill" });
  club.insertBefore(surface, logo);
  follow.insertBefore(circle, follow.childNodes[0]);
  for (const following of [true, false]) {
    show(following);
    assert.ok(club.childNodes[0] === surface, "the painted surface stays mounted");
    assert.ok(club.childNodes[1] === logo, "the fitted logo stays mounted");
    assert.equal(logo.getAttribute("data-image-state"), "ready");
    assert.equal(logo.getAttribute("style"), "width: 90px");
    assert.ok(club.childNodes[3] === lineup);
    assert.ok(club.childNodes[4] === follow);
    assert.ok(follow.childNodes[0] === circle);
    assert.equal(follow.getAttribute("aria-pressed"), String(following));
    assert.equal(follow.childNodes[1].nodeValue, following ? "Following" : "Follow");
  }
});

test("lineup and venue reordering preserve matching dancers while additions and removals take effect", () => {
  const { results, render } = fixture();
  render(card("a"), card("b"));
  const [a, b] = results.childNodes;
  const [one, two] = a.childNodes[2].childNodes;
  render(card("b"), card("c"), card("a", { dancers: ["two", "three", "one"] }));
  assert.equal(results.childNodes[0], b);
  assert.equal(results.childNodes[2], a);
  assert.equal(a.childNodes[2].childNodes[0], two);
  assert.equal(a.childNodes[2].childNodes[2], one);
  assert.equal(a.childNodes[2].childNodes[1].getAttribute("data-public-dancer-id"), "three");
  render(card("a", { dancers: ["two"] }));
  assert.deepEqual(results.childNodes, [a]);
  assert.deepEqual(a.childNodes[2].childNodes, [two]);
  assert.equal(one.parentNode, null);
  assert.equal(b.parentNode, null);
});

test("updated photo sources enter loading while another dancer's recovered image stays ready", () => {
  const { results, render } = fixture();
  render(card("a"));
  const [one, two] = results.childNodes[0].childNodes[2].childNodes;
  const oldPhoto = one.childNodes[0], recovered = two.childNodes[0];
  oldPhoto.setAttribute("data-image-state", "ready");
  recovered.setAttribute("src", "two-original.jpg?image_retry=1");
  recovered.removeAttribute("srcset");
  recovered.setAttribute("data-image-state", "ready");
  const update = card("a", { hours: "Closed" });
  const updatedPhoto = update.childNodes[2].childNodes[0].childNodes[0];
  updatedPhoto.setAttribute("src", "one-new.jpg");
  updatedPhoto.setAttribute("srcset", "one-new.jpg 1x");
  render(update);
  assert.notEqual(one.childNodes[0], oldPhoto);
  assert.equal(one.childNodes[0].getAttribute("src"), "one-new.jpg");
  assert.equal(one.childNodes[0].getAttribute("data-image-state"), "loading");
  assert.equal(oldPhoto.parentNode, null);
  assert.equal(two.childNodes[0], recovered);
  assert.equal(recovered.getAttribute("src"), "two-original.jpg?image_retry=1");
  assert.equal(recovered.getAttribute("data-image-state"), "ready");
  assert.equal(results.childNodes[0].childNodes[1].childNodes[0].nodeValue, "Closed");
});

test("unchanged data preserves runtime attributes and empty results remove stale cards", () => {
  const { results, render } = fixture();
  render(card("a"));
  const original = results.childNodes[0];
  original.setAttribute("aria-current", "true");
  render(card("a"));
  assert.equal(results.childNodes[0], original);
  assert.equal(original.getAttribute("aria-current"), "true");
  render();
  assert.equal(results.childNodes.length, 0);
  render(card("a", { dancers: [] }));
  assert.notEqual(results.childNodes[0], original);
  assert.equal(results.childNodes[0].childNodes[2].childNodes.length, 0);
});

test("card refreshes retain a recovered picture without reinstating the failed mobile source", () => {
  const portrait = label => new DomNode("ARTICLE", { "data-public-dancer-id": "dancer" }, [
    new DomNode("PICTURE", {}, [new DomNode("SOURCE", { srcset: "small.jpg 320w" }),
      new DomNode("IMG", { src: "photo.jpg", srcset: "photo.jpg 640w", "data-image-state": "loading" })]),
    new DomNode("SPAN", {}, [text(label)]),
  ]);
  const { results, render } = fixture();
  render(portrait("Working now"));
  const picture = results.childNodes[0].childNodes[0];
  const [source, image] = picture.childNodes;
  source.removeAttribute("srcset");
  image.removeAttribute("srcset");
  image.setAttribute("src", "photo.jpg?image_retry=1");
  image.setAttribute("data-image-state", "ready");
  render(portrait("Not working now"));
  assert.equal(results.childNodes[0].childNodes[0], picture);
  assert.equal(source.hasAttribute("srcset"), false);
  assert.equal(image.hasAttribute("srcset"), false);
  assert.equal(image.getAttribute("src"), "photo.jpg?image_retry=1");
  assert.equal(image.getAttribute("data-image-state"), "ready");
});

test("club profile feedback updates in place before and after a save", async () => {
  const actions = readFileSync(new URL("../src/live-shell/app/22-create-home-tv-landing-preloader.js", import.meta.url), "utf8");
  const handler = actions.slice(actions.indexOf("      const followVenueButton ="), actions.indexOf("      const venueJump ="));
  const button = new DomNode("BUTTON", {}, [text("Follow")]);
  const classes = new Set(["follow-venue-btn", "club-secondary-action"]);
  button.classList = { contains: key => classes.has(key), toggle: (key, on) => on ? classes.add(key) : classes.delete(key) };
  button.dataset = { venueFollow: "club-id" };
  const circle = new DomNode("CANVAS", { class: "club-circle-fill" });
  const label = button.childNodes[0];
  const state = {
    document: { createElement: () => ({ set innerHTML(value) { this.content = new DomNode("FRAGMENT", {}, [text(value)]); } }) },
    event: { target: { closest: () => button }, preventDefault() {}, stopPropagation() {} },
    authSession: { account: { id: "viewer" } },
    requireCustomerAccountForProfileAction: () => true,
    actionButtonLabel: (_icon, label) => label,
    resolveVenueByName: () => ({ id: "club-id", name: "Club", city: "Las Vegas" }),
    followedVenuesByCity: { "Las Vegas": [] }, customerSavedStateVersion: 0,
    getAuthenticatedJson: async () => ({}),
    postAuthenticatedJson: async (_url, data) => ({ ok: true, following: data.following }),
    window: { dispatchEvent() {} }, CustomEvent: class {},
    customerDashboard: { classList: { contains: () => false } },
    render() { state.renderStableMediaMarkup(button, state.followedVenuesByCity["Las Vegas"].length ? "Following" : "Follow"); },
    showToast(message) { throw new Error(message); },
  };
  vm.runInNewContext(`${reconciliation}\nasync function handleFollow() { ${handler} }`, state);
  state.rememberStableMediaNode(button);
  button.insertBefore(circle, label);
  for (const following of [true, false]) {
    const saving = state.handleFollow();
    assert.equal(classes.has("is-following"), following);
    assert.equal(classes.has("is-active"), false);
    assert.equal(label.nodeValue, following ? "Following" : "Follow");
    assert.ok(button.childNodes[0] === circle);
    await saving;
    assert.ok(button.childNodes[0] === circle && button.childNodes[1] === label);
    assert.equal(label.nodeValue, following ? "Following" : "Follow");
    assert.equal(button.disabled, false);
    assert.equal(button.hasAttribute("aria-busy"), false);
  }
});
