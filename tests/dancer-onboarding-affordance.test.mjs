import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const dashboard = await readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8");
const dashboardStyles = await readFile(new URL("../public/dashboard-base.css", import.meta.url), "utf8");
const onboarding = dashboard.match(/function DancerOnboardingCommand[\s\S]*?function DancerAvatarPanel/)?.[0] || "";

test("guided signup exposes the current step and gates continuation on media readiness", () => {
  assert.match(onboarding, /const currentStep = showProfile \? 2 : 3/);
  assert.match(onboarding, /role="progressbar"[\s\S]*?aria-valuemax=\{3\} aria-valuenow=\{currentStep\}/);
  assert.match(onboarding, /disabled=\{!renewingAgreement && !media\?\.ready\}/);
  assert.match(onboarding, /submitLabel=\{renewingAgreement \? "Save agreement" : "Save & continue"\}/);
  assert.doesNotMatch(onboarding, /dancer-onboarding-step-toggle/);
  assert.doesNotMatch(onboarding, /dancer-onboarding-step-state/);
});

test("profile submission leads to identity verification before club check-in", () => {
  assert.match(onboarding, /const showClub = submitted && !editing && ageVerified/);
  assert.match(onboarding, /submitted && !editing && <>\s*<div id="dancer-onboarding-age" hidden=\{showClub\}>\s*<DancerAgeVerificationGate/);
  assert.match(onboarding, /showClub && <div id="dancer-onboarding-nfc">\{venueVerificationContent\}/);
  assert.doesNotMatch(onboarding, /isPayoutStep|payoutSkipped|Commission payouts/);
});

test("onboarding cards are compact while the fixed navigation retains safe scrolling clearance", () => {
  assert.match(dashboardStyles, /\.dancer-onboarding-steps > li > button \{ width: 100%; min-height: 58px;/);
  assert.match(dashboardStyles, /\.dancer-onboarding-steps > li > button \{ min-height: 60px; grid-template-columns: 30px minmax\(0,1fr\) auto/);
  assert.match(dashboardStyles, /\.dashboard-shell-dancer \{ padding-bottom: max\(128px, calc\(env\(safe-area-inset-bottom\) \+ 104px\)\); \}/);
});

test("mobile checklist columns cannot leak into nested profile editor buttons", () => {
  assert.doesNotMatch(dashboardStyles, /\.dancer-onboarding-steps button\s*\{/);
  assert.match(dashboardStyles, /\.dancer-onboarding-steps > li > button \{ min-height: 82px;/);
});

test("Account settings uses the shared account chevron and retains setup help", async () => {
  const shared = await readFile(new URL("../app/components/dashboard-surfaces.css", import.meta.url), "utf8");
  const setup = await readFile(new URL("../app/dashboard/dancer-onboarding-compact.css", import.meta.url), "utf8");
  assert.match(dashboard, /<DashboardSection id="dancer-account"[^>]*emphasis="account"[^>]*helpContext="setup-account"/);
  assert.match(shared, /\.dashboard-account-controls > summary::after\s*\{[^}]*rotate\(45deg\)/);
  assert.match(shared, /\.dashboard-account-controls\[open\] > summary::after\s*\{[^}]*rotate\(225deg\)/);
  assert.doesNotMatch(setup, /details#dancer-account\s*(?:\{|> summary)/);
  assert.match(shared, /\.venue-dashboard-section-body, \.ir-panel\) > \.info-panel:not\([^)]+\) \{[^}]*background: transparent[^}]*padding: 0/);
  assert.match(setup, /& > \.account-controls-panel \{[^}]*border-top: 1px solid var\(--dash-edge\)/);
});
