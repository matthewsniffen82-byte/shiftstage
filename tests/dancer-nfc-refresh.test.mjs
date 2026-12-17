import * as display from "../src/lib/dancr/display-time.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import postcss from "postcss";
import { dancerCheckInState } from "../src/lib/dancr/dancer-check-in-state.ts";
import { formatEventTime } from "../src/lib/dancr/display-time.ts";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../app/dashboard/DancerNfcPanel.tsx", import.meta.url), "utf8");
const script = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function find(node, predicate) {
  if (!node || typeof node !== "object") return null;
  if (predicate(node)) return node;
  for (const child of [node.props?.children].flat(Infinity)) {
    const match = find(child, predicate);
    if (match) return match;
  }
  return null;
}

// Invoke the component's refresh handler with a mocked API; no browser or server.
function fixture(respond, props = {}) {
  const states = [], refs = [], requests = [];
  let stateIndex = 0, refIndex = 0;
  const mountEffects = [];
  const exports = {};
  vm.runInNewContext(script, { exports, AbortController, DOMException, Error, require: name => {
    if(name.endsWith("/display-time")) return display;
    if (name === "react") return {
      useState(initial) {
        const index = stateIndex++;
        if (!(index in states)) states[index] = initial;
        return [states[index], value => { states[index] = typeof value === "function" ? value(states[index]) : value; }];
      },
      useRef(initial) { return refs[refIndex++] ||= { current: initial }; },
      useEffect(callback) { mountEffects.push(callback); },
    };
    if (name === "../components/dashboard-dialog") return { confirmDashboardAction: async () => false };
    if (name === "react/jsx-runtime") return require(name);
    if (name === "../components/RefreshButton" || name === "../components/NfcIcon" || name === "../components/DancerCheckInHelp") return { default: () => null };
    if (name === "@/src/lib/dancr/visibility-mode") return { VISIBILITY_OPTIONS: [] };
    if (name === "@/src/lib/dancr/dancer-check-in-state") return { dancerCheckInState };
    if (name === "@/src/lib/dancr/display-time") return { formatEventTime };
    if (name === "./dashboard-session") return { requestDancerVenueVerificationJson: async options => {
      requests.push(options);
      return respond();
    } };
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  const pending = { clubApprovals: [{ status: "pending", venue: { id: "club" } }] };
  const tree = () => {
    stateIndex = refIndex = 0;
    return exports.default({ onboarding: true, initialNfcState: pending, ...props });
  };
  const refreshButton = () => find(tree(), node => node.props?.className === "dancer-nfc-refresh");
  tree();
  const cleanups = mountEffects.map(effect => effect());
  const unmount = () => cleanups.forEach(cleanup => cleanup?.());
  return {
    requests, unmount, refreshButton, tree,
    tapIcon: () => find(tree(), node => node.props?.className === "dancer-nfc-next-step-icon"),
    styles: () => find(tree(), node => node.type === "style").props.children,
    refresh: () => refreshButton().props.onClick(),
    status: () => find(tree(), node => node.props?.role === "status")?.props.children || "",
    busy: () => refreshButton().props.busy,
  };
}

test("first check-in shows the phone and two waves without a status action or redundant message", () => {
  const f = fixture(() => assert.fail("No refresh before the first tap"), { initialNfcState: null });
  assert.equal(f.tree().props.id, "dancer-venue-verification");
  assert.equal(f.tree().props["data-first-tap"], true);
  const icon = f.tapIcon();
  assert.equal(icon.type, "svg");
  assert.equal(icon.props["aria-hidden"], "true");
  assert.ok(find(icon, node => node.props?.className === "dancer-nfc-phone"));
  assert.equal(icon.props.children.filter(node => node.props.className?.includes("dancer-nfc-wave")).length, 2);
  assert.equal(f.refreshButton(), null);
  assert.equal(f.status(), "");
  assert.equal(f.requests.length, 0);
});

test("the first tap illustration stays still unless motion is allowed", () => {
  const css = postcss.parse(fixture(() => {}, { initialNfcState: null }).styles());
  const animations = [];
  css.walkDecls("animation", declaration => {
    assert.equal(declaration.parent.parent.params, "(prefers-reduced-motion: no-preference)");
    animations.push(declaration.value.split(" ")[0]);
  });
  assert.deepEqual(animations, ["dancer-nfc-tap", "dancer-nfc-signal"]);
});

test("outside onboarding, checking status without a tap reports no tap and only reads the API", async () => {
  const f = fixture(async () => ({ affiliations: [], enrollment: null, clubApprovals: [], profileAuthorization: { authorized: false } }),
    { onboarding: false, initialNfcState: null });
  assert.equal(f.tapIcon(), null);
  assert.equal(f.status(), "");
  const refreshing = f.refresh();
  assert.equal(f.busy(), true);
  await refreshing;
  assert.match(f.status(), /No club tap found\. Tap the club’s tag, choose your visibility, and confirm/);
  assert.equal(f.busy(), false);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].method, undefined);
  assert.equal(f.requests[0].body, undefined);
  assert.equal(f.requests[0].cache, "no-store");
});

for (const data of [
  { enrollment: { status: "pending" } },
  { enrollment: { status: "expired" } },
  { clubApprovals: [{ status: "pending", venue: { id: "club" } }] },
  { clubApprovals: [{ status: "rejected", venue: { id: "club" } }] },
  { clubApprovals: [{ status: "approved", venue: { id: "club" } }] },
]) test(`an unactivated profile with ${JSON.stringify(data)} is not reported as activated`, async () => {
  const f = fixture(async () => ({ ...data, profileAuthorization: { authorized: false } }));
  await f.refresh();
  assert.doesNotMatch(f.status(), /Profile activation confirmed|Working Now is active/);
});

for (const data of [
  { profileAuthorization: { authorized: true, profileStatus: "approved" } },
]) test(`activation requires affirmative server state: ${JSON.stringify(data)}`, async () => {
  const f = fixture(async () => data);
  await f.refresh();
  assert.match(f.status(), /Approved—tap again to check in/);
});

test("revoked access is not mistaken for an account that never tapped", async () => {
  const f = fixture(async () => ({ affiliations: [{ status: "revoked" }] }));
  await f.refresh();
  assert.match(f.status(), /No completed check-in found/);
});

test("returning to the first tap after refresh hides the status and its button", async () => {
  const f = fixture(async () => ({ affiliations: [], profileAuthorization: { authorized: false } }), {
    initialAffiliations: [{ status: "active" }], initialNfcState: { profileAuthorization: { authorized: true } },
  });
  await f.refresh();
  assert.ok(f.tapIcon());
  assert.equal(f.refreshButton(), null);
  assert.equal(f.status(), "");
});

test("checking a still-pending club shows a short confirmation and reports a later decision", async () => {
  const venue = { id: "club", name: "Club" };
  let data = { clubApprovals: [{ status: "pending", venue }] };
  const f = fixture(async () => data, { initialNfcState: data });
  assert.equal(f.tapIcon(), null);
  assert.equal(f.refreshButton().props.label, "Check status");
  await f.refresh();
  assert.equal(f.status(), "Checked just now");
  data = { clubApprovals: [{ status: "rejected", venue }] };
  await f.refresh();
  assert.match(f.status(), /Club request declined/);
});

test("a failed check reports the error instead of claiming there is no tap", async () => {
  const f = fixture(async () => { throw new Error("Unable to refresh venue access."); });
  await f.refresh();
  assert.equal(f.status(), "Unable to refresh venue access.");
  assert.equal(f.busy(), false);
});

test("a stale refresh cannot overwrite the latest activation status", async () => {
  const responses = [];
  const f = fixture(() => new Promise(resolve => responses.push(resolve)));
  const first = f.refresh(), second = f.refresh();
  assert.equal(f.requests[0].signal.aborted, true);
  responses[1]({ clubApprovals: [{ status: "pending", venue: { id: "club" } }] });
  await second;
  responses[0]({ profileAuthorization: { authorized: true } });
  await first;
  assert.equal(f.status(), "Checked just now");
});

test("Connected clubs shows one list, limits reminders to pending decisions and keeps removal behind options", async () => {
  const venue = { id: "club", name: "First club", city: "Las Vegas" };
  const until = new Date(Date.now() + 60_000).toISOString();
  const summaries = [];
  const ui = fixture(() => assert.fail("A cancelled removal must never send a request"), {
    onboarding: false, compactAuthorized: true,
    initialAffiliations: [{ id: "access", venue, status: "active" }],
    initialNfcState: { clubApprovals: [
      { venue, status: "pending" },
      { venue: { id: "other" }, status: "pending" },
      { venue: { id: "old" }, status: "pending", expiresAt: "2000-01-01T00:00:00Z" },
    ] },
    cooldowns: [{ id: "club", until }],
    onClubSummaryChange: summary => summaries.push(summary),
  });
  assert.deepEqual(summaries, ["1 approved club · 1 pending"]);
  assert.equal(ui.tree().type, "article");
  assert.equal(ui.refreshButton().props.label, "Refresh check-in access");
  assert.equal(find(ui.tree(), node => node.type === "time").props.dateTime, until);
  const options = find(ui.tree(), node => node.props?.className === "dancer-club-menu");
  assert.equal(options.type, "details");
  assert.equal(options.props.open, undefined);
  assert.equal(find(options, node => node.type === "summary").props["aria-label"], "Options for First club");
  const remove = find(options, node => node.type === "button");
  assert.equal(remove.props.children, "Remove club access");
  remove.props.onClick({ currentTarget: { closest: () => null } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.requests.length, 0);
  ui.unmount();
});
