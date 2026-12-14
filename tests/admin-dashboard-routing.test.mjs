import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [adminRoute, operationsRoute, adminClient, liveApp, authStyles] = await Promise.all([
  readFile(new URL("../app/admin/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/admin/operations/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/admin/AdminClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-auth.v1.css", import.meta.url), "utf8"),
]);

test("/admin opens the routed production admin workspace", () => {
  assert.match(adminRoute, /import AdminClient from "\.\/AdminClient"/);
  assert.match(adminRoute, /return <AdminClient \/>/);
  assert.doesNotMatch(adminRoute, /redirect\(/);
  assert.match(liveApp, /function handleAdminDashboardDeepLink\(\)/);
  assert.match(liveApp, /params\.get\("dancr_dashboard"\) !== "admin"/);
  assert.match(liveApp, /function openAdminDashboard\(\) \{\s*window\.location\.assign\("\/admin"\);\s*\}/);
  assert.match(
    liveApp,
    /!handleAdminDashboardDeepLink\(\) && !handleVenueDashboardDeepLink\(\) && !handleDancerDashboardDeepLink\(\)/,
  );
});

test("advanced admin operations stay available through the canonical dashboard", () => {
  assert.match(operationsRoute, /import AdminClient from "\.\.\/AdminClient"/);
  assert.match(operationsRoute, /return <AdminClient \/>/);
  assert.match(liveApp, /href="\/admin\/operations"[^>]*>Open full operations center<\/a>/);
  assert.match(
    adminClient,
    /return_to=\$\{encodeURIComponent\("\/admin"\)\}/,
  );
});

test("admin uses the same routed dashboard chrome and structured loading hierarchy", () => {
  assert.match(adminClient, /className="admin-shell dashboard-shell-admin"/);
  assert.match(adminClient, /className="dashboard-head admin-dashboard-head dashboard-identity-header"/);
  assert.match(adminClient, /className="dashboard-identity-back-row"/);
  assert.match(adminClient, /className="dashboard-identity-row"/);
  assert.match(adminClient, /<DashboardCloseButton/);
  assert.match(adminClient, /fallbackHref=\{homeDiscoveryHref\("tonight"\)\}/);
  assert.match(adminClient, /<AdminDashboardLoadingState \/>/);
  assert.match(adminClient, /className="admin-dashboard-loading-command"/);
  assert.match(adminClient, /className="admin-dashboard-loading-actions"/);
  assert.match(adminClient, /className="admin-dashboard-loading-metrics"/);
  assert.match(adminClient, /\.admin-workspace-nav \{[^}]*grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/);
  assert.match(adminClient, /\.admin-shell\.dashboard-shell-admin \{[^}]*safe-area-inset-top/);
  assert.match(adminClient, /@media \(max-width: 680px\)[\s\S]*?\.admin-workspace-nav \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(adminClient, /className="top-nav"/);
});

test("admin authentication follows the same responsive form hierarchy as other sign-in pages", () => {
  assert.match(adminClient, /\.sign-in \{ max-width: 520px; display: grid; gap: 14px; padding: 18px;/);
  assert.match(adminClient, /\.sign-in \.forgot-password \{ width: 100%; min-height: 44px; justify-self: stretch;/);
  assert.match(adminClient, /\.sign-in > button\[type="submit"\] \{ width: 100%; min-height: 48px;[\s\S]*?var\(--dancr-color-brand-primary\)/);
  assert.match(adminClient, /@media \(max-width: 680px\)[\s\S]*?\.sign-in \{ gap: 13px; padding: 16px; \}/);

  assert.match(liveApp, /<form class="auth-card auth-form admin-login-form" id="adminLoginForm">/);
  assert.match(liveApp, /class="auth-tabs admin-auth-tabs" aria-label="Admin auth mode"/);
  assert.match(liveApp, /id="adminLoginBtn" type="submit">Sign in<\/button>/);
  assert.match(liveApp, /#adminDashboard \.admin-login-form \{[\s\S]*?display: grid !important;[\s\S]*?gap: 14px !important;[\s\S]*?padding: 18px !important;/);
  assert.match(liveApp, /#adminDashboard \.admin-login-form \.forgot-password-link \{[\s\S]*?width: 100% !important;[\s\S]*?min-height: 44px !important;/);
  assert.match(liveApp, /else button\.textContent = "Sign in";/);
});

test("admin login inputs prevent iPhone focus zoom without disabling user zoom", () => {
  assert.match(
    adminClient,
    /\.sign-in input \{ min-height: 48px; border-radius: 12px; background: var\(--dancr-color-control-secondary\); font-size: 16px; \}/,
  );
  assert.match(
    liveApp,
    /#adminDashboard \.admin-login-form \.field > input,[\s\S]*?#adminDashboard \.admin-login-form \.password-wrap > input \{[\s\S]*?font-size: 16px !important;/,
  );
  assert.doesNotMatch(`${adminClient}\n${liveApp}`, /maximum-scale\s*=\s*1|user-scalable\s*=\s*no/);
});

test("public sign-in groups VIP and platform admin access below the form card", () => {
  const auth = liveApp.slice(liveApp.indexOf('id="authPage"'), liveApp.indexOf('id="dancerSignupPage"'));
  assert.match(auth, /id="authClose"[\s\S]*?id="authPageTitle">Sign in<\/h2>\s*<\/div>\s*<div class="auth-card auth-choice-card">/);
  const links = auth.match(/<\/div>\s*<nav class="auth-access-links"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
  assert.ok(links);
  assert.match(links, /id="vipSignInLink" href="\/vip">VIP sign in<\/a>/);
  assert.match(links, /id="platformAdminAuthLink" href="\/admin" aria-label="Open Platform admin sign in or signup">Platform admin<\/a>/);
  assert.doesNotMatch(auth.match(/<form[^>]*id="authForm"[\s\S]*?<\/form>/)[0], /vipSignInLink|platformAdminAuthLink/);
  assert.match(authStyles, /#authPage > \.page-inner \{[^}]*gap: var\(--dancr-content-gap\)/);
  assert.match(authStyles, /#authPage\.venue-request-succeeded \.auth-access-links \{ display: none !important;/);
});
