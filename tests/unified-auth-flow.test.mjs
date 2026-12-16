import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PASSWORD_REQUIREMENTS } from "../src/lib/dancr/password-policy.ts";

const [liveApp, authRoute, account] = await Promise.all([
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../app/api/auth/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/account/AccountClient.tsx", import.meta.url), "utf8"),
]);

test("public sign-in resolves the real database role while admin remains strict", () => {
  assert.match(authRoute, /const expectedRole = role === "admin" \? "admin" : null/);
  assert.match(authRoute, /authResponse\(data\.user\.id, expectedRole, data\.session, false, data\.user\)/);
  assert.match(authRoute, /expectedRole: AuthRole \| null/);
  assert.match(authRoute, /if \(!account\?\.role\) \{[\s\S]*?This account is not ready for sign in/);
  assert.match(authRoute, /if \(expectedRole && account\.role !== expectedRole\)/);
  assert.match(authRoute, /if \(account\.role === "venue" && account\.accountState === "active"\) \{[\s\S]*?getVenueForAccount/);
});

test("the public auth surface has one sign-in and three concise signup paths", () => {
  assert.match(liveApp, /id="authSignInTab"[^>]*>Sign in<\/button>/);
  assert.match(liveApp, /id="authCreateTab"[^>]*>Create account<\/button>/);
  assert.match(liveApp, /id="authForm" data-auth-view="unified"/);
  assert.match(liveApp, /id="vipSignInLink" href="\/vip">VIP sign in/);
  assert.doesNotMatch(liveApp, /id="dancerLoginForm"|id="venueLoginSubmit"/);
  assert.match(liveApp, /id="customerSignupBtn"[\s\S]*?<strong>Guest<\/strong>/);
  assert.match(liveApp, /id="customerSignupBtn"[\s\S]*?class="auth-account-choice-icon"/);
  assert.doesNotMatch(liveApp, /class="auth-account-choice-number"/);
  assert.match(liveApp, /Save favorites and Club Deals\./);
  assert.match(liveApp, /id="openDancerSignup"[\s\S]*?<strong>Dancer<\/strong>/);
  assert.match(liveApp, /id="venueSignupBtn"[\s\S]*?<strong>Club<\/strong>/);
  assert.match(liveApp, /function setAuthEntryMode\(mode\)/);
  assert.match(liveApp, /if \(!loggedIn\) \{[\s\S]*?openAuthRole\("customer"\)/);
});

test("Create account lists VIP below Club as an invitation disclosure, not a signup path", () => {
  const overview = liveApp.match(/<div[^>]*id="authOverview"[^>]*>[\s\S]*?<\/div>/)?.[0] || "";
  const vip = overview.match(/<details class="auth-vip-invite" id="vipInviteOnly">[\s\S]*?<\/details>/)?.[0] || "";
  assert.ok(overview.indexOf('id="venueSignupBtn"') < overview.indexOf('id="vipInviteOnly"'));
  assert.match(vip, /<summary class="role-option account-option auth-account-choice">/);
  assert.match(vip, /<strong>VIP <span class="auth-vip-invite-label">&middot; Invite only<\/span><\/strong>/);
  assert.match(vip, /Access by club invitation\./);
  assert.match(vip, /Open the private invitation link sent by your club to set up VIP access\./);
  assert.match(vip, /Contact the club if you need an invitation\./);
  assert.doesNotMatch(vip, /<form|<input|<button|href=|\bdisabled\b|\bopen[\s>]/);
  assert.match(liveApp, /id="vipSignInLink" href="\/vip">VIP sign in<\/a>/);
  assert.match(liveApp, /document\.getElementById\("authOverview"\)\.hidden = !isCreate/);
});

test("VIP invitation disclosure retains a keyboard focus indicator and a wrapping mobile layout", () => {
  assert.match(liveApp, /#authPage \.auth-vip-invite > summary \{[^}]*box-sizing: border-box;[^}]*list-style: none;/);
  assert.match(liveApp, /#authPage \.auth-vip-invite > summary:focus-visible \{[^}]*outline: 2px solid #c4b5fd !important;/);
  assert.match(liveApp, /#authPage \.auth-vip-invite-label \{[^}]*display: inline-block;[^}]*font-size: 12px;/);
  assert.match(liveApp, /#authPage \.auth-vip-invite \.auth-account-choice-arrow \{[^}]*transform: rotate\(90deg\);/);
  assert.match(liveApp, /#authPage \.auth-vip-invite\[open\] \.auth-account-choice-arrow \{[^}]*transform: rotate\(-90deg\);/);
});

test("guest signup clearly explains private visibility and email confirmation", () => {
  const signupNoteRule = liveApp.match(/\.auth-signup-note \{[^}]*\}/)?.[0] || "";

  assert.match(
    liveApp,
    /id="customerSignupNote" hidden>[\s\S]*?class="auth-signup-note-lock" aria-hidden="true"[\s\S]*?Your guest account and activity aren’t shown publicly\. We’ll email you a confirmation link\./
  );
  assert.match(signupNoteRule, /grid-template-columns: auto minmax\(0, 1fr\);/);
  assert.match(signupNoteRule, /border-color: rgba\(255, 255, 255, \.12\) !important;/);
  assert.match(signupNoteRule, /background: rgba\(255, 255, 255, \.035\) !important;/);
  assert.match(liveApp, /\.auth-signup-note\[hidden\] \{\s*display: none !important;\s*\}/);
  assert.doesNotMatch(liveApp, /Private by default\. Check your email to confirm after creating it\./);
  assert.match(liveApp, /saveAuthResume\("customer", pendingAccountAuthReturnTo \|\| "\/dashboard\/customer\?confirmed=1"\)/);
});

test("the selected auth tab is highlighted while the submit action uses the primary brand color", () => {
  assert.match(liveApp, /#authPage \.auth-entry-tab \{[^}]*background: transparent !important;/);
  assert.match(liveApp, /#authPage \.auth-entry-tab\.active \{[^}]*border-color: rgba\(196, 181, 253, \.4\) !important;/);
  assert.match(liveApp, /#authPage \.auth-entry-tab\.active \{[^}]*background: linear-gradient\(135deg, #51278b, #35204f\) !important;/);
  assert.match(liveApp, /#authPage :is\(button, a, input, select, textarea\):focus-visible \{[^}]*outline: 2px solid #c4b5fd !important;/);
  assert.match(liveApp, /#authPage #authSubmit \{[^}]*linear-gradient\(110deg, var\(--dancr-color-brand-primary\), #6d28d9\)/);
});

test("unified sign-in opens the dashboard returned by the production account", () => {
  const handler = liveApp.match(
    /document\.getElementById\("authForm"\)\.addEventListener\("submit"[\s\S]*?\n    \}\);/,
  )?.[0] || "";
  assert.match(handler, /const signedInRole = result\.account\?\.role/);
  assert.match(handler, /signedInRole === "dancer"[\s\S]*?startRealDancerSession/);
  assert.match(handler, /signedInRole === "venue"[\s\S]*?startVenueDashboardSession/);
  assert.match(handler, /signedInRole !== "customer"/);
  assert.match(handler, /prepareRealCustomerDashboardState\(\)/);
});

test("confirmation cooldowns begin only after a successful email send", () => {
  assert.match(liveApp, /function startConfirmationResendCooldown\(button, readyText = "Resend confirmation email", seconds = 60\)/);
  assert.match(liveApp, /if \(confirmationSent\) \{\s*startConfirmationResendCooldown\(submit\)/);
  assert.match(liveApp, /confirmationSent = true;[\s\S]*?Confirmation sent/);
  assert.doesNotMatch(liveApp, /Check email or spam folder/);
  assert.doesNotMatch(liveApp, /55 seconds|55s/);
});

test("dancer and venue signups explain their real approval requirements", () => {
  for (const source of [liveApp, account]) {
    const step = source.match(/<div class(?:Name)?="dancer-signup-progress"[\s\S]*?<\/strong>\s*<div class(?:Name)?="flow-progress-track"[^>]*>[\s\S]*?<\/div>/)?.[0] || "";
    assert.match(step, /<i class(?:Name)?="is-current"/);
    assert.equal(step.match(/<i\b/g)?.length, 3);
    assert.match(step, /role="progressbar" aria-label="Dancer signup"/);
    assert.match(step, /aria-valuetext="Step 1 of 3 · Email &amp; password"/);
    assert.match(step, />Step 1 of 3 · Email &amp; password<\/strong>/);
    assert.match(step, /aria-valuemax=(?:"3"|\{3\})/);
  }
  assert.match(liveApp, /id="dancerPassword"[^>]*autocomplete="new-password"[^>]*minlength="6"/);
  assert.doesNotMatch(liveApp, /Your account is free\. Your public profile goes live only after/);
  assert.match(liveApp, /id="venueSignupCode"[^>]*minlength="30"[^>]*maxlength="30"/);
  assert.match(liveApp, /function openVenueSignup\(\)[\s\S]*?setVenueAuthMode\("signup"\)/);
});

test("both dancer signup forms put a single privacy note below the password fields", () => {
  const form = liveApp.match(/<form class="auth-form" id="dancerSignupForm">[\s\S]*?<\/form>/)?.[0] || "";
  for (const source of [form, account]) {
    const notes = source.match(/<section class(?:Name)?="auth-signup-guidance"[^>]*>[\s\S]*?<\/section>/g) || [];
    assert.equal(notes.length, 1);
    assert.equal((notes[0].match(/<p>/g) || []).length, 1);
    assert.match(notes[0], /Your profile stays private until verified and approved\./);
    assert.match(notes[0], /href="\/privacy"[^>]*>Privacy Policy<\/(?:a|Link)>/);
    assert.doesNotMatch(notes[0], /confirm your email|Dancer Agreement|before submitting|upload photos/i);
  }
  assert.match(account, /className="dancer-signup-card">\s*\{credentials\}\s*<section className="auth-signup-guidance"/);
  assert.match(form, /id="dancerPasswordRequirements" data-password-requirements="dancerPassword"/);
  for (const requirement of PASSWORD_REQUIREMENTS) {
    assert.ok(form.includes(requirement), requirement);
  }
  assert.match(form, /id="dancerSignupForm">\s*<div class="auth-card dancer-signup-card">[\s\S]*?id="dancerEmail"[\s\S]*?id="dancerPassword"[\s\S]*?id="dancerConfirmPassword"[\s\S]*?<section class="auth-signup-guidance"/);
  assert.match(form, /<\/section>\s*<\/div>\s*<button class="action-btn" type="submit">Create dancer account<\/button>/);
  assert.match(liveApp, /setDancerSignupStatus\("Confirmation sent"\)/);
});
