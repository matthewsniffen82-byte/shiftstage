import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const code = ts.transpileModule(readFileSync("app/dashboard/CustomerProfileViewer.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const id = "00000000-0000-4000-8000-000000000001";
function fixture(props = {}, request = async () => ({}), sameSession = () => true) {
  const states = [], exports = {};
  let cursor = 0;
  class Element { constructor(link) { this.link = link; } closest() { return this.link; } }
  vm.runInNewContext(code, {
    exports, URL, Element, window: { location: { origin: "https://example.invalid" } },
    require: name => name === "react" ? {
      useState(initial) { const i = cursor++; if (!(i in states)) states[i] = initial; return [states[i], value => { states[i] = value; }]; },
    } : name === "react/jsx-runtime" ? require(name)
      : name === "./dashboard-session" ? { requestDashboardJson: request }
      : name.endsWith("/browser-session") ? { captureBrowserAuthSessionGuard: () => sameSession }
      : { ClubProfileDialog: "dialog" },
  });
  const children = { type: "Dashboard", props: { children: "Unfinished form" } };
  const render = () => { cursor = 0; return exports.CustomerProfileViewer({ children, ...props }); };
  const link = { href: "https://example.invalid/?city=Las+Vegas&profile=star", target: "", hasAttribute: () => false,
    dataset: { profileId: id, profileName: "Star", profileCity: "Las Vegas", profileWorking: "true", profileVenue: "Club" },
    querySelector: () => ({ currentSrc: "https://example.invalid/card.jpg", closest: () => link }) };
  const event = overrides => ({ button: 0, target: new Element(link), defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...overrides });
  return { render, event, link, children };
}

test("all customer cards use one warm viewer and keep the dashboard mounted", () => {
  const f = fixture();
  let tree = f.render();
  assert.equal(tree.props.children[2].props.prewarm, true);
  const event = f.event();
  tree.props.children[0].props.onClickCapture(event);
  tree = f.render();
  assert.equal(event.defaultPrevented, true);
  assert.equal(tree.props.children[0].props.children, f.children);
  const viewer = tree.props.children[2].props;
  assert.equal(viewer.profile, null, "The frame must authorize public content itself");
  assert.equal(viewer.profileId, id);
  assert.equal(viewer.publicSlug, "star");
  assert.equal(viewer.loadingIdentity.sourceCard, f.link, "animate from the tapped dashboard card");
  assert.equal(viewer.loadingIdentity.photoUrl, "https://example.invalid/card.jpg");
  assert.equal(viewer.loadingIdentity.city, "Las Vegas");
  assert.equal(viewer.loadingIdentity.venueName, "Club");
  assert.equal(viewer.loadingIdentity.workingNow, true);
  viewer.onClose();
  assert.equal(f.render().props.children[2].props.profileId, "");
  assert.equal(f.render().props.children[0].props.children, f.children);
});

test("guest links carry the matching avatar, responsive sources and crop separately from the tapped portrait", () => {
  const avatar = { imageUrl: "https://example.invalid/avatar.jpg", imageSrcSet: "https://example.invalid/small.jpg 96w", imageFocalX: 0, imageFocalY: 27 };
  const dancer = { id, imageUrl: "https://example.invalid/portrait.jpg", imageSrcSet: "https://example.invalid/m.jpg 320w", avatar };
  for (const saved of [
    { follows: [{ dancerId: id, dancer }] },
    { favorites: [{ dancer }] },
    { goingSignals: [{ shift: { dancer } }] },
    { venueFollows: [{ venue: { activity: { workingDancers: [{ id, ...avatar }] } } }] },
    { follows: [{ dancer: { id, ...avatar, avatar: null } }] },
  ]) {
    const f = fixture({ saved });
    f.render().props.children[0].props.onClickCapture(f.event());
    const selection = f.render().props.children[2].props.loadingIdentity;
    assert.equal(selection.photoUrl, saved.venueFollows ? "" : "https://example.invalid/card.jpg");
    if (!saved.venueFollows && selection.avatarUrl !== selection.primaryPhotoUrl) {
      assert.equal(selection.primaryPhotoUrl, dancer.imageUrl);
      assert.equal(selection.primaryPhotoSrcSet, dancer.imageSrcSet);
    }
    assert.equal(selection.avatarUrl, avatar.imageUrl);
    assert.equal(selection.avatarSrcSet, avatar.imageSrcSet);
    assert.equal(selection.avatarPosition, "0% 27%");
  }
});

test("a missing guest crop cannot borrow a different dancer's avatar", () => {
  const f = fixture({ saved: { follows: [{ dancerId: id, dancer: { id: "another", imageUrl: "https://example.invalid/other.jpg" } }] } });
  f.render().props.children[0].props.onClickCapture(f.event());
  assert.equal(f.render().props.children[2].props.loadingIdentity.avatarUrl, "");
});

test("dashboard public links animate in place from a disappearing activation link", () => {
  const owner = { id, stageName: "Star", city: "Miami", photoUrl: "https://example.invalid/main.jpg",
    avatarUrl: "https://example.invalid/crop.jpg", avatarSrcSet: "https://example.invalid/crop-96.jpg 96w", avatarPosition: "8% 0%" };
  const f = fixture({ owner });
  f.link.href = "https://example.invalid/dancers/star?return_to=%2Fdashboard%2Fdancer";
  f.link.querySelector = () => null;
  f.link.closest = () => null;
  const rect = { left: 12, top: 30, width: 70, height: 48 };
  f.link.getBoundingClientRect = () => rect;
  const controls = () => f.render().props.children[0].props;
  const viewer = () => f.render().props.children[2].props;
  controls().onPointerDownCapture(f.event({ isPrimary: true, ctrlKey: true }));
  assert.equal(viewer().prefetchProfile, undefined);
  controls().onPointerDownCapture(f.event({ isPrimary: true }));
  assert.equal(viewer().prefetchProfile.slug, "star");
  assert.equal(viewer().profileId, "");
  controls().onPointerCancelCapture();
  assert.equal(viewer().prefetchProfile, undefined);
  controls().onPointerDownCapture(f.event({ isPrimary: true }));
  const click = f.event();
  controls().onClickCapture(click);
  assert.equal(click.defaultPrevented, true);
  assert.equal(viewer().prefetchProfile, undefined);
  assert.equal(viewer().publicSlug, "star");
  assert.equal(viewer().loadingIdentity.photoUrl, owner.photoUrl);
  assert.equal(viewer().loadingIdentity.avatarUrl, owner.avatarUrl);
  assert.equal(viewer().loadingIdentity.avatarSrcSet, owner.avatarSrcSet);
  assert.equal(viewer().loadingIdentity.avatarPosition, owner.avatarPosition);
  assert.equal(viewer().loadingIdentity.sourceRect, rect);
  assert.equal(viewer().loadingIdentity.city, "Miami");
  viewer().onClose();
  assert.equal(viewer().profileId, "");
});

test("the plan's text link opens from its matching portrait, just like the photo link", () => {
  const f = fixture();
  const portrait = {};
  const image = { currentSrc: "https://example.invalid/plan.jpg", closest: selector => {
    assert.equal(selector, `a[data-profile-id="${id}"]`);
    return portrait;
  } };
  f.link.querySelector = () => null;
  f.link.closest = () => ({ querySelector: () => image });
  f.render().props.children[0].props.onClickCapture(f.event());
  const selection = f.render().props.children[2].props.loadingIdentity;
  assert.equal(selection.sourceCard, portrait);
  assert.equal(selection.photoUrl, image.currentSrc);
});

test("cancelling before the viewer appears does not refresh saved activity", () => {
  let reads = 0;
  const f = fixture({ onSavedChange() {} }, async () => { reads++; return {}; });
  f.render().props.children[0].props.onClickCapture(f.event());
  f.render().props.children[2].props.onClose("pending");
  assert.equal(f.render().props.children[2].props.profileId, "");
  assert.equal(reads, 0);
});

test("modified clicks, new tabs, downloads and foreign URLs retain ordinary link behavior", () => {
  for (const override of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    const f = fixture(), event = f.event(override);
    f.render().props.children[0].props.onClickCapture(event);
    assert.equal(f.render().props.children[2].props.profileId, "");
  }
  for (const change of [{ target: "_blank" }, { hasAttribute: () => true }, { href: "https://foreign.invalid/?profile=star" }, { href: "https://example.invalid/venues/club" }, { dataset: { profileId: "invalid" } }]) {
    const f = fixture(); Object.assign(f.link, change);
    const event = f.event(); f.render().props.children[0].props.onClickCapture(event);
    assert.equal(event.defaultPrevented, false);
  }
});

test("unavailable customer profiles close the viewer and show a retry message", () => {
  const f = fixture();
  f.render().props.children[0].props.onClickCapture(f.event());
  f.render().props.children[2].props.onError();
  const tree = f.render();
  assert.equal(tree.props.children[2].props.profileId, "");
  assert.match(tree.props.children[1].props.children, /unavailable.*try again/i);
});

test("confirmed follows and Going appear immediately, and closing reconciles actions without overwriting edits", async () => {
  const saved = { follows: [{ dancerId: id, notificationsEnabled: true }], goingSignals: [
    { shiftId: "past", shift: { status: "posted", endsAt: "2020-01-01T00:00:00Z", dancer: { id } } },
    { shiftId: "active", shift: { status: "posted", endsAt: "2099-01-01T00:00:00Z", dancer: { id } } },
  ], dealSaves: [{ dealId: "device", deviceOnly: true }] };
  const updates = [];
  const f = fixture({ saved, onSavedChange: update => updates.push(update) }, async () => ({ saved: { follows: [], goingSignals: [] } }));
  f.render().props.children[0].props.onClickCapture(f.event());
  const viewer = f.render().props.children[2].props;
  assert.deepEqual(JSON.parse(JSON.stringify(viewer.publicActions)), { following: true, notificationsEnabled: true, goingShiftIds: ["active"] });
  viewer.onClose();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(updates[0](saved).follows, []);
  assert.equal(updates[0](saved).dealSaves, saved.dealSaves, "Local saved deals survive reconciliation");
  const newer = { ...saved, follows: [{ dancerId: "another" }] };
  assert.equal(updates[0](newer), newer, "An older read cannot overwrite a newer dashboard edit");
});

test("a profile close read cannot overwrite a different signed-in account", async () => {
  let active = true, finish;
  const response = new Promise(resolve => { finish = resolve; });
  const f = fixture({ saved: {}, onSavedChange: () => assert.fail("Changed account cannot receive this response") }, () => response, () => active);
  f.render().props.children[2].props.onClose();
  active = false; finish({ saved: { follows: [] } });
  await new Promise(resolve => setImmediate(resolve));
});
