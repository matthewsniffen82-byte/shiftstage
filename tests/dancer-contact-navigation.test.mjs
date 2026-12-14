import assert from "node:assert/strict";
import { readFileSync } from "./helpers/dashboard-test-fs.mjs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { dancerCheckInState } from "../src/lib/dancr/dancer-check-in-state.ts";
import { selectedClubMediaRows } from "../src/lib/dancr/club-media-status.ts";

const home = readFileSync(new URL("../outputs/index.html", import.meta.url), "utf8");
const dashboard = readFileSync(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;

function contact({ session = true, loginFlag = true, cachedApproval = false, role = "dancer", accountState = "active" } = {}) {
  const destinations = [], signIns = [];
  const context = {
    authSession: session ? { accessToken: "fixture", account: { role, accountState } } : null,
    isDancerSession: () => session && role === "dancer",
    isCustomerSession: () => false,
    isVenueSession: () => session && role === "venue",
    isVenueLoggedIn: loginFlag && role === "venue",
    isDancerLoggedIn: loginFlag && role === "dancer",
    isCustomerLoggedIn: false,
    dancerSetup: { approval: cachedApproval },
    openAuthRole: role => signIns.push(role),
    window: { location: { assign: url => destinations.push(url) } },
    openDancerDashboard: () => assert.fail("Contact must never open the legacy dancer dashboard"),
  };
  const functions = ["vipDashboardHref", "activeSupportRole", "openUnifiedDashboard", "openContactAdmin"].map(name => {
    const source = home.match(new RegExp(`    function ${name}\\([\\s\\S]*?\\n    }`))?.[0];
    assert.ok(source, `${name} must exist`);
    return source;
  });
  runInNewContext(functions.join("\n") + "\nopenContactAdmin();", context);
  return { destinations, signIns };
}

for (const cachedApproval of [false, true]) test(`dancer Contact uses current messaging regardless of cached approval (${cachedApproval})`, () => {
  assert.deepEqual(contact({ cachedApproval }).destinations, ["/dashboard/dancer#dancer-support"]);
});

test("dancer Contact works before the old login flag catches up", () => {
  assert.deepEqual(contact({ loginFlag: false }).destinations, ["/dashboard/dancer#dancer-support"]);
});

test("an expired dancer session opens sign-in instead of the legacy dashboard", () => {
  const result = contact({ session: false });
  assert.deepEqual(result.destinations, []);
  assert.deepEqual(result.signIns, ["dancer"]);
});

for (const accountState of ["active", "disabled"]) test(`venue Contact opens messaging for an ${accountState} account`, () => {
  assert.deepEqual(contact({ role: "venue", accountState, loginFlag: false }).destinations, ["/dashboard/venue#venue-support"]);
});

// Exercise the real dashboard branch and approval helper with saved profile states.
const approval = {};
runInNewContext(compile(readFileSync(new URL("../src/lib/dancr/profile-approval.ts", import.meta.url), "utf8")), { exports: approval });
const panelSource = dashboard.slice(dashboard.indexOf("function DancerPanel("), dashboard.indexOf("\nfunction DancerActivationConfirmation("));
const panelCode = compile(panelSource + "\nexport { DancerPanel };");
function sections(profile, accountState = "active", agreement) {
  const exports = {};
  const components = Object.fromEntries([...panelSource.matchAll(/<([A-Z][A-Za-z0-9]*)/g)].map(match => [match[1], match[1]]));
  runInNewContext(panelCode, {
    ...components, exports,
    require: () => ({ jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) }),
    useState: initial => [typeof initial === "function" ? initial() : initial, () => {}],
    useEffect() {}, useCallback: fn => fn,
    effectiveDancerProfileStatus: approval.effectiveDancerProfileStatus,
    dancerCheckInState, selectedClubMediaRows,
    useDancerClubMedia: () => ({ statuses: [], requirements: [], activeClub: null }),
    useDancerMediaClubSelection: state => state,
    useDancerProfileVideos: () => ({ uploadedVideos: [], isMediaLoading: false, mediaError: "" }),
    dancerNeedsCommissionPayoutSetup: () => false,
    dancerAvatarPreview: () => ({ needsAvatarRefresh: false }),
    dancerMediaNotices: () => [],
    dancerPhotoItemsFromProfile: () => [],
    rejectedPhotoItemsFromProfile: () => [],
    persistedDancerStageName: () => "Fixture",
    normalizePhotoStatus: value => value, photoStatusLabel: () => "Approved",
    formatCents: () => "$0", formatRankMove: () => "—",
    saveDancerProfileEditor() {},
  });
  const tree = exports.DancerPanel({ profile, accountState, agreement, affiliations: [] });
  const walk = node => Array.isArray(node) ? node.flatMap(walk)
    : node?.props ? [node, ...Object.values(node.props).flatMap(walk),
      ...(node.type === "DancerDashboardWorkspace" && typeof node.props.profile === "function" ? walk(node.props.profile(true)) : [])] : [];
  return walk(tree);
}

for (const profile of [
  { status: "draft", verification_status: "pending" },
  { status: "pending_review", verification_status: "pending", photo_review_status: "approved" },
  { status: "approved", verification_status: "pending", photo_review_status: "approved" },
]) test(`pre-tap profile stays in onboarding (${profile.status})`, () => {
  const nodes = sections(profile);
  assert.ok(nodes.some(node => node.type === "DancerOnboardingCommand"));
  assert.ok(!nodes.some(node => ["dancer-overview", "dancer-schedule", "dancer-performance"].includes(node.props?.id)));
});

test("a fully approved dancer gets the full dashboard even while incognito", () => {
  const nodes = sections({ status: "approved", verification_status: "approved", venue_approved_at: "2026-09-07T12:00:00Z", is_public: false });
  assert.ok(!nodes.some(node => node.type === "DancerOnboardingCommand"));
  assert.ok(nodes.some(node => node.type === "DancerProfileWorkspace"));
  const workspace = nodes.find(node => node.type === "DancerDashboardWorkspace");
  assert.equal(workspace.props.profile(false).props.active, false);
  assert.equal(workspace.props.profile(true).props.active, true);
  for (const id of ["dancer-overview", "dancer-schedule", "dancer-performance"]) {
    assert.ok(nodes.some(node => node.props?.id === id), `${id} should be present`);
  }
});

test("an approved dancer reviews revised terms inside onboarding until acceptance is saved", () => {
  const profile = { status: "approved", verification_status: "approved", venue_approved_at: "2026-09-07T12:00:00Z", is_public: false };
  const nodes = sections(profile, "active", { required: true, accepted: false });
  const onboarding = nodes.find(node => node.type === "DancerOnboardingCommand");
  assert.ok(onboarding);
  assert.equal(onboarding.props.agreementReviewRequired, true);
  assert.equal(onboarding.props.profile, profile);
  assert.equal(onboarding.props.effectiveStatus, "approved");
  assert.ok(!nodes.some(node => node.type === "DancerDashboardWorkspace"));
  assert.ok(!sections(profile, "active", { required: true, accepted: true }).some(node => node.type === "DancerOnboardingCommand"));
});

test("Contact targets messaging inside Help & resources and opens its collapsed ancestors after loading", () => {
  const account = dashboard.slice(dashboard.indexOf("const dancerSettings ="), dashboard.indexOf("const dancerAccountContent ="));
  assert.match(account, /<summary>Help & resources<\/summary>\s*<SupportInboxPanel[^>]*panelId="dancer-support"/);
  const inbox = dashboard.slice(dashboard.indexOf("function SupportInboxPanel("), dashboard.indexOf("\nfunction AccountControlsPanel("));
  assert.match(inbox, /<DashboardHelpShortcut panelId=\{panelId\}/);
  const start = dashboard.indexOf('  useEffect(() => {\n    if (isLoading || state.error || role === "customer") return;');
  const end = dashboard.indexOf('\n\n  const updateProfile', start);
  assert.ok(start >= 0 && end > start);
  const effect = dashboard.slice(start, end);
  class Details { open = false; parentElement = null; }
  const accountDetails = new Details();
  const calls = [];
  const support = { parentElement: accountDetails, scrollIntoView: () => calls.push("scroll"), focus: () => calls.push("focus") };
  let pendingFrame;
  const context = {
    isLoading: true, state: {}, role: "dancer", initialSection: undefined,
    supportReady: true, initialSectionTargetRef: { current: "" },
    useEffect: fn => fn(), HTMLDetailsElement: Details,
    document: { getElementById: id => id === "dancer-support" ? support : null },
    window: { location: { hash: "#dancer-support" }, requestAnimationFrame: fn => { pendingFrame = fn; return 1; }, cancelAnimationFrame() {} },
  };
  runInNewContext(effect, context);
  assert.equal(pendingFrame, undefined, "wait for the loaded profile and support panel");
  context.isLoading = false;
  runInNewContext(effect, context);
  pendingFrame();
  assert.equal(accountDetails.open, true);
  assert.deepEqual(calls, ["scroll", "focus"]);
});

test("paused venue Contact waits for deferred messaging and navigates only once", () => {
  const start = dashboard.indexOf('  useEffect(() => {\n    if (isLoading || state.error || role === "customer") return;');
  const end = dashboard.indexOf('\n\n  const updateProfile', start);
  const effect = dashboard.slice(start, end);
  class Details { open = false; parentElement = null; }
  const account = new Details();
  const calls = [];
  const support = { parentElement: account, scrollIntoView: () => calls.push("scroll"), focus: () => calls.push("focus") };
  let mounted = false, pendingFrame, previousDependencies;
  const context = {
    isLoading: true, state: { account: { accountState: "disabled" } }, role: "venue", initialSection: undefined,
    supportReady: false, initialSectionTargetRef: { current: "" }, HTMLDetailsElement: Details,
    useEffect: (callback, dependencies) => {
      if (!previousDependencies || dependencies.some((value, index) => !Object.is(value, previousDependencies[index]))) callback();
      previousDependencies = dependencies;
    },
    document: { getElementById: id => mounted && id === "venue-support" ? support : null },
    window: { location: { hash: "#venue-support" }, requestAnimationFrame: callback => { pendingFrame = callback; return 1; }, cancelAnimationFrame() {} },
  };
  const render = () => {
    pendingFrame = undefined;
    runInNewContext(effect, context);
    pendingFrame?.();
  };
  render();
  context.isLoading = false;
  render();
  assert.deepEqual(calls, [], "recovery can render before messaging without losing the destination");
  assert.equal(context.initialSectionTargetRef.current, "");
  mounted = true;
  context.supportReady = true;
  context.state.supportThreads = [];
  render();
  assert.equal(account.open, true);
  assert.deepEqual(calls, ["scroll", "focus"], "opening Contact must land on messaging when it arrives");
  context.state.supportThreads = [{ id: "refreshed-thread" }];
  render();
  // A later reload must not steal the user's position after Contact has landed.
  context.isLoading = true;
  render();
  context.isLoading = false;
  render();
  assert.deepEqual(calls, ["scroll", "focus"]);
});

test("a dashboard card reports only its own toggles and keeps linked messages in view", () => {
  const start = dashboard.indexOf("function DashboardSection(");
  const end = dashboard.indexOf("\nfunction DashboardLoadingState(", start);
  const exports = {}, calls = [], changes = [], support = {}, summary = {};
  const section = { open: true, querySelector: () => summary, contains: el => el === support || el === summary, scrollIntoView: () => calls.push("heading") };
  const document = { activeElement: support };
  const jsx = (type, props) => ({ type, props });
  runInNewContext(compile(dashboard.slice(start, end) + "\nexport { DashboardSection };"), {
    exports, document, DashboardHelpArea: "HelpArea", require: () => ({ jsx, jsxs: jsx }),
    useState: initial => [initial, () => {}],
    window: { requestAnimationFrame: fn => fn(), matchMedia: () => ({ matches: true }) },
  });
  const card = exports.DashboardSection({ id: "venue-tools", title: "Tools & help", helpContext: "venue-tools", onOpenChange: open => changes.push(open) });
  assert.equal(card.type, "details");
  card.props.onToggle({ target: support, currentTarget: section });
  assert.deepEqual(changes, [], "nested disclosures leave the parent state alone");
  card.props.onToggle({ target: section, currentTarget: section });
  assert.deepEqual(changes, [true]);
  assert.deepEqual(calls, [], "preserve the messaging destination");
  section.open = false;
  card.props.onToggle({ target: section, currentTarget: section });
  assert.deepEqual(changes, [true, false]);
  section.open = true;
  document.activeElement = summary;
  card.props.onToggle({ target: section, currentTarget: section });
  assert.deepEqual(calls, ["heading"], "manual section opening still aligns the heading");
});
