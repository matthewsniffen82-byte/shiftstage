import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const dashboard = await readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8");
const onboarding = dashboard.match(/function DancerOnboardingCommand[\s\S]*?function DancerAvatarPanel/)?.[0] || "";

test("onboarding rows expose explicit controls from the existing authoritative state", () => {
  assert.match(onboarding, /const controlLabel = step\.locked[\s\S]*?"Locked"[\s\S]*?"Complete"[\s\S]*?"Continue" : "Start"[\s\S]*?"Verify"/);
  assert.match(onboarding, /const displayComplete = step\.complete/);
  assert.match(onboarding, /disabled=\{step\.locked\}/);
  assert.match(onboarding, /className="dancer-onboarding-step-control-icon"[\s\S]*?<rect x="5" y="10"/);
  assert.doesNotMatch(onboarding, /dancer-onboarding-step-toggle/);
  assert.doesNotMatch(onboarding, /dancer-onboarding-step-state/);
});

test("profile setup proceeds directly to club verification", () => {
  assert.match(onboarding, /label: "Create profile"/);
  assert.match(onboarding, /label: "Club & media approval"/);
  assert.doesNotMatch(onboarding, /isPayoutStep|payoutSkipped|Commission payouts/);
});

test("onboarding cards are compact while the fixed navigation retains safe scrolling clearance", () => {
  assert.match(dashboard, /\.dancer-onboarding-steps > li > button \{ width: 100%; min-height: 58px;/);
  assert.match(dashboard, /\.dancer-onboarding-steps > li > button \{ min-height: 60px; grid-template-columns: 30px minmax\(0,1fr\) auto/);
  assert.match(dashboard, /\.dashboard-shell-dancer \{ padding-bottom: max\(128px, calc\(env\(safe-area-inset-bottom\) \+ 104px\)\); \}/);
});

test("mobile checklist columns cannot leak into nested profile editor buttons", () => {
  assert.doesNotMatch(dashboard, /\.dancer-onboarding-steps button\s*\{/);
  assert.match(dashboard, /\.dancer-onboarding-steps > li > button \{ min-height: 82px;/);
});

test("Account settings uses the shared account chevron and retains setup help", async () => {
  const shared = await readFile(new URL("../app/components/dashboard-surfaces.css", import.meta.url), "utf8");
  const setup = await readFile(new URL("../app/dashboard/dancer-onboarding-compact.css", import.meta.url), "utf8");
  assert.match(dashboard, /<DashboardSection id="dancer-account"[^>]*emphasis="account"[^>]*helpContext="setup-account"/);
  assert.match(shared, /\.dashboard-account-controls > summary::after\s*\{[^}]*rotate\(45deg\)/);
  assert.match(shared, /\.dashboard-account-controls\[open\] > summary::after\s*\{[^}]*rotate\(225deg\)/);
  assert.doesNotMatch(setup, /details#dancer-account\s*(?:\{|> summary)/);
});
