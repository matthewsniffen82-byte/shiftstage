import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "./helpers/dashboard-test-fs.mjs";
import { refreshButtonModule } from "./helpers/refresh-button.mjs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { effectiveDancerProfileStatus } from "../src/lib/dancr/profile-approval.ts";
import { dancerAvatarPreview } from "../app/dashboard/dancer-avatar-preview.ts";

const nodeRequire = createRequire(import.meta.url);
const require = name => name === "../components/dashboard-ui" ? nodeRequire("../app/components/dashboard-ui.ts") : nodeRequire(name);
const source = readFileSync(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8");
function compile(source, context = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require, ...context });
  return exports;
}
const identity = compile(readFileSync(new URL("../app/dashboard/DancerDashboardIdentity.tsx", import.meta.url), "utf8"));
const guestIdentity = compile(readFileSync(new URL("../app/dashboard/CustomerDashboardIdentity.tsx", import.meta.url), "utf8"));
const start = source.indexOf("  const title = useMemo(");
const end = source.indexOf("\n  return (", start);
const headerStart = source.indexOf('      <section className="dashboard-identity-header" data-account-kind={role}', end);
const headerEnd = source.indexOf("</section>", headerStart) + "</section>".length;
// The header uses identity and loading state; account tools are tested on the complete page below.
const identityEnd = source.indexOf("  const dancerControls =", start);
const loadingStart = source.indexOf('  if (role === "dancer" && isLoading && !state.error)', identityEnd);
const header = compile('export function Header({state, isLoading, role = "dancer", dancerWorkingNow = false}) {' + source.slice(start, identityEnd) + source.slice(loadingStart, end) + ' return (' + source.slice(headerStart, headerEnd).trim() + ');}', {
  useMemo: fn => fn(), dashboardName: profile => profile?.stage_name || "", homeDiscoveryHref: () => "/", effectiveDancerProfileStatus, dancerAvatarPreview,
  DancerDashboardAvatar: identity.DancerDashboardAvatar, DashboardCloseButton: () => React.createElement("button", null, "Close"),
  CustomerDashboardAvatar: guestIdentity.CustomerDashboardAvatar,
  DashboardHelp: () => React.createElement("button", null, "Help & Messages"),
  RefreshButton: refreshButtonModule.default, isRefreshing: false, refreshDashboard() {},
  DashboardStyles: () => null,
  VenueDashboardIcon: () => null,
  DashboardSignInRecovery: () => React.createElement("button", null, "Sign in"), retryDashboard: () => {},
});
const renderHeader = (state, isLoading, role = "dancer", dancerWorkingNow = false) => renderToStaticMarkup(React.createElement(header.Header, { state, isLoading, role, dancerWorkingNow }));

const shared = readFileSync(new URL("../app/dashboard/DashboardShared.tsx", import.meta.url), "utf8");
const { DashboardSection } = compile(shared.slice(shared.indexOf("export function DashboardSection("), shared.indexOf("function alignOpenedDashboardSection(")), {
  useState: React.useState,
  DashboardHelpArea: ({ children }) => children,
});
const account = compile('export function Account({state}) { const role = "dancer", isLoading = false; ' + source.slice(start, loadingStart) + ' return dancerAccountContent; }', {
  useMemo: fn => fn(), dashboardName: profile => profile?.stage_name || "", homeDiscoveryHref: () => "/", effectiveDancerProfileStatus, dancerAvatarPreview,
  updateAccountDetails() {}, setDancerUnread() {}, DashboardSection, loadAttempt: { revision: 0 },
  CustomerAccountPanel: () => React.createElement('p', null, 'Sign-in details'),
  AccountControlsPanel: () => React.createElement('p', null, 'Sign out · Account controls'),
  NotificationPanel: () => React.createElement('p', null, 'Notification inbox'),
  DancerNotificationSettings: () => React.createElement('p', null, 'Notification preferences · Phone notifications'),
  SupportInboxPanel: () => React.createElement('p', null, 'Open support'),
  DancerAgreementLink: ({ children }) => React.createElement('a', null, children),
});

test("dancer setup keeps Help & Messages available without the circular refresh button", () => {
  for (const state of [
    { profile: { status: "draft" } },
    { profile: { status: "pending_review", verification_status: "pending" } },
    { profile: { status: "approved", verification_status: "approved" }, agreement: { required: true, accepted: false } },
  ]) {
    const html = renderHeader({ account: { id: "active", role: "dancer" }, ...state }, false);
    assert.match(html, /Help &amp; Messages/);
    assert.doesNotMatch(html, /mydancr-refresh-button/);
  }
});

test("Guest, approved Dancer and Club headers keep one circular refresh beside the title below Help", () => {
  for (const [role, label] of [["customer", "guest"], ["dancer", "dancer"], ["venue", "club"]]) {
    const state = {
      account: { id: "active", role },
      profile: role === "dancer" ? { status: "approved", verification_status: "approved" } : undefined,
    };
    const html = renderHeader(state, false, role);
    const [back, identity] = html.split('class="dashboard-identity-row"');
    assert.match(back, /Help &amp; Messages/);
    assert.doesNotMatch(back, /mydancr-refresh-button/);
    assert.equal(html.match(/mydancr-refresh-button/g)?.length, 1);
    assert.ok(identity.includes("<h1>") && identity.indexOf("</h1>") < identity.indexOf(`aria-label="Refresh ${label} dashboard"`));
    assert.doesNotMatch(renderHeader(state, true, role), /mydancr-refresh-button/);
    assert.doesNotMatch(renderHeader({ ...state, error: "Sign in", signInRequired: true }, false, role), /mydancr-refresh-button/);
  }
});

test("manual refresh reuses live Club updates or reloads Guest and Dancer data in place", () => {
  const start = source.indexOf("function refreshDashboard() {");
  const handler = "export " + source.slice(start, source.indexOf("\n  }", start) + 4);
  for (const role of ["customer", "dancer", "venue"]) {
    const events = [];
    const context = {
      role, isRefreshing: false,
      notifyVenueOperationsChanged: () => events.push("operations"),
      refreshVenueDashboard: showStatus => events.push(["club", showStatus]),
      setIsRefreshing: value => events.push(["busy", value]),
      setLoadAttempt: update => {
        const next = update({ revision: 4, refresh: false });
        events.push(["reload", next.revision, next.refresh]);
      },
    };
    compile(handler, context).refreshDashboard();
    assert.deepEqual(events, role === "venue" ? ["operations", ["club", true]] : [["busy", true], ["reload", 5, true]]);
    events.length = 0;
    compile(handler, { ...context, isRefreshing: true }).refreshDashboard();
    assert.deepEqual(events, []);
  }
});

test('onboarding account tools contain essentials without notifications or a second help launcher', () => {
  for (const [status, agreement, accountState] of [
    ['draft'], ['pending_review'], ['rejected'],
    ['approved', { required: true, accepted: false }],
    ['approved', undefined, 'disabled'],
  ]) {
    const html = renderToStaticMarkup(React.createElement(account.Account, { state: { profile: { status }, agreement, account: { accountState: accountState || 'active' } } }));
    assert.match(html, /<details class="dashboard-account-controls" id="dancer-account"[^>]*><summary>Account settings<\/summary>/);
    assert.equal((html.match(/<summary>/g) || []).length, 1);
    assert.doesNotMatch(html, /dancer-dashboard-section-icon|venue-dashboard-section-toggle|venue-dashboard-account-grid/);
    assert.match(html, /Sign-in details and account controls/);
    assert.match(html, /Sign out · Account controls/);
    assert.doesNotMatch(html, /Notification inbox|Notification preferences|Phone notifications|Open support|Open guides|Read agreement/);
    assert.equal(html.includes('open=""'), false);
  }
});

test('completed dancers retain their account notification settings and support tools', () => {
  for (const agreement of [undefined, { required: true, accepted: true }]) {
    const html = renderToStaticMarkup(React.createElement(account.Account, { state: { profile: { status: 'approved', verification_status: 'approved' }, agreement } }));
    assert.match(html, /<section id="dancer-account"[^>]+aria-label="Account">/);
    assert.match(html, /class="venue-dashboard-inner-grid venue-dashboard-account-grid"/);
    assert.match(html, /<details[^>]+id="dancer-notification-settings"[^>]*><summary>Notification preferences<\/summary>/);
    assert.match(html, /<summary>Help &amp; resources<\/summary>[\s\S]*?Open support[\s\S]*?Onboarding guides[\s\S]*?Dancer Agreement/);
    assert.match(html, /<details class="dashboard-account-controls"><summary>Account controls<\/summary>/);
    assert.match(html, /Notification inbox/); assert.match(html, /Notification preferences · Phone notifications/);
    assert.match(html, /Open support/); assert.match(html, /Dancer Agreement/); assert.match(html, /Sign-in details/);
    assert.doesNotMatch(html, /open=""/);
  }
});

test("the approved header keeps incognito and club-only profiles distinct from public profiles", () => {
  const profile = { stage_name: "Demo", status: "approved", verification_status: "approved" };
  for (const [visibility, label] of [[{ is_incognito: true, is_public: true }, "Incognito"], [{ is_public: false }, "Club roster only"]]) {
    const html = renderHeader({ profile: { ...profile, ...visibility } }, false);
    assert.ok(html.includes(label));
    assert.doesNotMatch(html, /Public profile/);
  }
});

test("the profile avatar ring follows Working Now independently of public visibility", () => {
  for (const isPublic of [true, false]) {
    const state = { profile: { stage_name: "Stacy", status: "approved", verification_status: "approved", avatarPhotoUrl: "/avatar.jpg", is_public: isPublic } };
    const inactive = renderHeader(state, false);
    assert.match(inactive, /data-dancer-avatar=""/);
    assert.match(inactive, /data-dancer-avatar-border=""/);
    assert.doesNotMatch(inactive, /data-working-now|, working now/);
    const active = renderHeader(state, false, "dancer", true);
    assert.match(active, /data-working-now="true"/);
    assert.match(active, /aria-label="Stacy profile photo, working now"/);
    assert.doesNotMatch(renderHeader({ ...state, error: "Sign in again" }, false, "dancer", true), /data-working-now/);
    assert.doesNotMatch(renderHeader({ ...state, account: { accountState: "disabled" } }, false, "dancer", true), /data-working-now/);
  }
});

test("initial and cached-account loading states show no placeholder dashboard", () => {
  for (const state of [{}, { account: { displayName: "Account Name", accountState: "approved" } }]) {
    const html = renderHeader(state, true);
    assert.match(html, /class="dashboard-sr-only" role="status"/);
    assert.doesNotMatch(html, /dashboard-identity-header|dancer-dashboard-avatar|Complete your profile|Account Name|dashboard-identity-status is-live|Loading your dashboard…/);
  }
});

test("a loaded stage name and avatar replace the loading identity", () => {
  const html = renderHeader({ profile: { stage_name: "Stacy", status: "approved", verification_status: "approved", avatarPhotoUrl: "/avatar.jpg", is_public: true } }, false);
  assert.match(html, /<h1>Stacy<\/h1>/);
  assert.match(html, /src="\/avatar.jpg"/);
  assert.match(html, /dashboard-identity-status"[^]*?Public profile<\/span>/);
  assert.doesNotMatch(html, /Loading your dashboard|Complete your profile|avatar-placeholder/);
});

test("opening a public dancer profile carries only the published crop even during a replacement review", () => {
  const panels = readFileSync(new URL("../app/dashboard/DancerDashboardPanels.tsx", import.meta.url), "utf8");
  const preview = panels.slice(panels.indexOf("  const publicPreview ="), panels.indexOf("  return <DashboardProfileViewer"));
  const { select } = compile("export function select(profile, photos, isPublic, isIncognito) {" + preview + "return publicPreview;}", {
    persistedDancerStageName: profile => profile.stage_name,
  });
  const dancer = { id: "one", slug: "star", stage_name: "Star", avatarPhotoUrl: "/face.jpg",
    avatarPhotoSrcSet: "/face-small.jpg 96w", avatarPhotoFocalX: 0, avatarPhotoFocalY: 17,
    pending_photo_reviews: [{ is_primary: true, status: "pending_review", avatarPreviewUrl: "/private.jpg" }] };
  const photos = [{ isPrimary: true, status: "pending", imageUrl: "/replacement.jpg" },
    { isPrimary: true, status: "approved", imageUrl: "/published.jpg" }];
  const card = select(dancer, photos, true, false);
  assert.equal(card.photoUrl, "/published.jpg");
  assert.equal(card.avatarUrl, "/face.jpg");
  assert.equal(card.avatarSrcSet, "/face-small.jpg 96w");
  assert.equal(card.avatarPosition, "0% 17%");
  assert.equal(select(dancer, photos, true, true), null);
  assert.equal(select(dancer, photos, false, false), null);
});

test("the header circle shows the checked private avatar while main photo approval is pending", () => {
  const html = renderHeader({ profile: { stage_name: 'Ty', status: 'draft', pending_photo_reviews: [
    { id: 'main', is_primary: true, status: 'pending_review', avatarPreviewUrl: '/private-avatar.jpg' },
  ] } }, false);
  assert.match(html, /src="\/private-avatar.jpg"/);
  assert.match(html, /object-position:50% 50%/);
  assert.doesNotMatch(html, />T<|dashboard-identity-status is-live/);
});

test("the header ignores gallery avatars and unchecked or superseded main photo previews", () => {
  for (const reviews of [
    [{ id: 'gallery', upload_context: 'profile_gallery', status: 'pending_review', avatarPreviewUrl: '/wrong.jpg' }],
    [{ id: 'main', is_primary: true, status: 'moderating', avatarPreviewUrl: '/wrong.jpg' }],
    [{ id: 'main', is_primary: true, status: 'rejected', avatarPreviewUrl: '/wrong.jpg' }],
    [{ id: 'new', is_primary: true, status: 'moderating' }, { id: 'old', is_primary: true, status: 'pending_review', avatarPreviewUrl: '/wrong.jpg' }],
  ]) {
    const html = renderHeader({ profile: { stage_name: 'Ty', pending_photo_reviews: reviews } }, false);
    assert.match(html, />T</); assert.doesNotMatch(html, /src="\/wrong.jpg"/);
  }
});

test("replacing or deleting a pending avatar restores the saved header photo and its crop", () => {
  const profile = { stage_name: 'Ty', avatarPhotoUrl: '/saved.jpg', avatarPhotoFocalX: 35, avatarPhotoFocalY: 42 };
  const pending = renderHeader({ profile: { ...profile, pending_photo_reviews: [
    { id: 'replacement', upload_context: 'profile_main', status: 'pending_review', avatarPreviewUrl: '/replacement.jpg' },
  ] } }, false);
  assert.match(pending, /src="\/replacement.jpg"/); assert.doesNotMatch(pending, /src="\/saved.jpg"/);
  const restored = renderHeader({ profile }, false);
  assert.match(restored, /src="\/saved.jpg"/); assert.match(restored, /object-position:35% 42%/);
});

test("missing identity is an onboarding prompt only after a successful load", () => {
  assert.match(renderHeader({ profile: { status: "draft" } }, false), /Complete your profile/);
  const failed = renderHeader({ error: "Sign in to open this dashboard." }, false);
  assert.match(failed, /<h1>Dancer dashboard<\/h1>/);
  assert.doesNotMatch(failed, /Complete your profile|>CY<|dashboard-identity-status is-live/);
});

test("data-loading failures offer retry while authentication failures offer sign-in recovery", () => {
  for (const role of ["dancer", "venue"]) {
    const failed = renderHeader({ error: "Unable to load dashboard.", signInRequired: false }, false, role);
    assert.match(failed, />Try again<\/button>/);
    assert.doesNotMatch(failed, />Sign in<\/button>/);
    const expired = renderHeader({ error: "Your sign-in expired.", signInRequired: true }, false, role);
    assert.match(expired, />Sign in<\/button>/);
    assert.doesNotMatch(expired, />Try again<\/button>/);
  }
});

test("club identity uses its saved name and city instead of the manager's account name", () => {
  const html = renderHeader({ account: { displayName: "Manager Name" }, profile: { name: "Velvet Room", city: "Las Vegas" } }, false, "venue");
  assert.match(html, /<h1>Velvet Room<\/h1>/); assert.match(html, /Las Vegas/); assert.match(html, />Club<\/span>/);
  assert.doesNotMatch(html, /Manager Name|View public site/);
});

test("guest identity uses the signed-in guest name for the heading and initials", () => {
  const html = renderHeader({ account: { id: "guest-1", role: "customer", displayName: "Alex Rivera" } }, false, "customer");
  assert.match(html, /<h1>Alex Rivera<\/h1>/); assert.match(html, />AR<\/span>/);
  assert.match(html, />Guest<\/span>/); assert.doesNotMatch(html, /Explore MyDancr|Your night, privately organized/);
});

test("the initial dancer page has one decorative spinner and one accessible loading announcement", () => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: name => {
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "./dancer-avatar-preview") return { dancerAvatarPreview };
    return new Proxy(() => null, { get: (_target, key) => key === "__esModule" ? false : () => null });
  } });
  const html = renderToStaticMarkup(React.createElement(exports.default, { role: "dancer" })).replace(/<style>[\s\S]*?<\/style>/g, "");
  assert.match(html, /aria-busy="true"/);
  assert.equal((html.match(/class="venue-dashboard-loading-spinner" aria-hidden="true"/g) || []).length, 1);
  assert.equal((html.match(/role="status"/g) || []).length, 1);
  assert.doesNotMatch(html, /dashboard-head|loading-row|loading-command|loading-metrics|dashboard-grid|Complete your profile|Loading your dashboard…/);
});

test("the paused page exposes account controls without onboarding or active dancer tools", () => {
  const exports = {};
  let stateIndex = 0;
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: name => {
    if (name === "react") return { ...React, useState(initial) {
      const index = stateIndex++;
      return React.useState(index === 0 ? {
        account: { role: "dancer", accountState: "disabled", email: "fixture@example.test" },
        profile: null, agentAccess: { active: true },
      } : index === 1 ? false : initial);
    } };
    if (name === "react/jsx-runtime") return require(name);
    if (name === "./dancer-avatar-preview") return { dancerAvatarPreview };
    if (name === "next/dynamic") return { default: () => () => null };
    if (name === "../components/dashboard-help-scope") return { DashboardHelpProvider: ({ children }) => children, DashboardHelpArea: ({ children }) => children };
    if (name === "./CustomerAccountPanel") return { default: ({ account }) => React.createElement("article", null, account.email) };
    return new Proxy(() => null, { get: (_target, key) => key === "__esModule" ? false : () => null });
  } });
  const html = renderToStaticMarkup(React.createElement(exports.default, { role: "dancer" })).replace(/<style>[\s\S]*?<\/style>/g, "");
  assert.match(html, /<h1>Dancer dashboard<\/h1>/);
  assert.match(html, /Account paused/);
  assert.doesNotMatch(html, /id="dancer-account"[^>]*open=""/);
  assert.match(html, /Reactivate account/);
  assert.match(html, />Reactivate<\/button>/);
  assert.match(html, /fixture@example.test/);
  assert.doesNotMatch(html, /Complete your profile|dancer-schedule|dancer-profile-media|agent-dashboard-shortcut|dashboard-identity-status is-live/);
});
