import * as vipEntry from '../src/lib/dancr/vip-entry.ts';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { createRootContentSecurityPolicy } from "../src/lib/security/root-content-security-policy.mjs";

const require = createRequire(import.meta.url);
const callbackSource = readFileSync(new URL("../app/auth/callback/route.ts", import.meta.url), "utf8");
function compile(source, dependencies, extra = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText, { exports, URL, URLSearchParams, Response, Request, Error,
    require: (name) => { if (name in dependencies) return dependencies[name]; throw new Error(name); },
    ...extra,
  });
  return exports;
}
const session = { accessToken: "test-access", refreshToken: "test-refresh", account: { role: "dancer" } };

async function callbackFixture(query, hash, valid = true, options = {}) {
  const dependencies = Object.fromEntries([...callbackSource.matchAll(/from "([^"]+)"/g)].map((match) => [match[1], {}]));
  dependencies["@/src/lib/security/root-content-security-policy.mjs"] = { createRootContentSecurityPolicy };
  dependencies["@/src/lib/dancr/safe-return-path"] = { safeLocalReturnPath: (path) => path?.startsWith("/") && !path.startsWith("//") ? path : "" };
  dependencies["@/src/lib/dancr/browser-session"] = { BROWSER_AUTH_SESSION_KEY: "session" };
  dependencies["@/src/lib/dancr/vip-entry"] = vipEntry;
  const callback = compile(callbackSource, dependencies);
  const response = await callback.GET(new Request(`https://mydancr.com/auth/callback${query}`));
  const html = await response.text();
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const navigations = [], writes = [], elements = {};
  let stored = null;
  const redirectTimers = new Set();
  const document = { title: "callback", getElementById: (id) => elements[id] ||= { hidden: true } };
  await vm.runInNewContext(script.replace("void completeCallback();", "completeCallback();"), {
    URL, URLSearchParams, document, AbortController,
    setTimeout(callback, delay) { if (delay !== 1200) return setTimeout(callback, delay); const timer = { callback }; redirectTimers.add(timer); return timer; },
    clearTimeout(timer) { if (!redirectTimers.delete(timer)) clearTimeout(timer); },
    window: { location: { hash, search: query, pathname: "/auth/callback", origin: "https://mydancr.com", replace: (path) => navigations.push(path) }, history: { replaceState() {} } },
    localStorage: { getItem: () => { if (options.storageReadBlocked) throw new Error("Blocked"); return stored; }, setItem: (key, value) => { if (options.storageBlocked) throw new Error("Blocked"); stored = value; writes.push({ key, value }); }, removeItem: (key) => { stored = null; writes.push({ removed: key }); } },
    fetch: async () => {
      if (options.networkFailure) throw new Error("Network failed");
      return { status: options.status || (valid ? 200 : 401), ok: valid, json: async () => valid ? { ok: true, session, account: session.account } : { ok: false } };
    },
  });
  return { navigations, writes, elements,
    continueAutomatically() { for (const timer of redirectTimers) { redirectTimers.delete(timer); timer.callback(); } },
  };
}

const recoveryHash = "#access_token=test-access&refresh_token=test-refresh&type=recovery";
test("VIP recovery carries the invitation through both query and fragment callbacks", async () => {
  const destination = '/vip/invite/vip_' + 'a'.repeat(48);
  for (const query of ['?type=recovery&', '?']) {
    const result = await callbackFixture(query + 'vip_return_to=' + encodeURIComponent(destination), recoveryHash);
    assert.deepEqual(result.navigations, ['/account/reset-password?return_to=' + encodeURIComponent(destination)]);
  }
  for (const destination of ['https://evil.test', '//evil.test', '/vip/invite/vip_short', '/admin', '/vip?return_to=//evil.test']) {
    const result = await callbackFixture('?type=recovery&vip_return_to=' + encodeURIComponent(destination), recoveryHash);
    assert.deepEqual(result.navigations, ['/account/reset-password']);
  }
});
test("fragment-only recovery opens the password form instead of the dancer dashboard", async () => {
  const result = await callbackFixture("", recoveryHash);
  assert.deepEqual(result.navigations, ["/account/reset-password"]);
  assert.equal(JSON.parse(result.writes[0].value).accessToken, "test-access");
});
test("password setup callbacks retain the invitation and setup step, including expired links", async () => {
  const destination = '/vip/invite/vip_' + 'a'.repeat(48);
  const query = '?type=recovery&vip_setup=1&vip_return_to=' + encodeURIComponent(destination);
  const expected = '/account/reset-password?return_to=' + encodeURIComponent(destination) + '&setup=1';
  assert.deepEqual((await callbackFixture(query, recoveryHash)).navigations, [expected]);
  assert.deepEqual((await callbackFixture(query, '')).navigations, [expected + '&error=expired']);
  const invalid = await callbackFixture('?type=recovery&vip_setup=1&vip_return_to=//evil.test', recoveryHash);
  assert.deepEqual(invalid.navigations, ['/account/reset-password']);
});
test("VIP signup and repeat magic links open verified password setup instead of signup or sign-in", async () => {
  const destination = '/vip/invite/vip_' + 'e'.repeat(48);
  const query = '?reset_target=account_password&vip_setup=1&role=customer&vip_return_to=' + encodeURIComponent(destination);
  const expected = '/account/reset-password?return_to=' + encodeURIComponent(destination) + '&setup=1';
  for (const type of ['signup', 'magiclink', 'email']) {
    const result = await callbackFixture(query, recoveryHash.replace('recovery', type));
    assert.deepEqual(result.navigations, [expected]);
    assert.equal(JSON.parse(result.writes[0].value).accessToken, 'test-access');
  }
  assert.deepEqual((await callbackFixture(query, '')).navigations, [expected + '&error=expired']);
});
test("recovery takes precedence over dashboard return paths and signup flags", async () => {
  for (const query of ["?dancr_reset=1&role=dancer&return_to=/dashboard/dancer", "?type=recovery&return_to=/dashboard/customer", "?role=dancer&dancr_confirm=1"]) {
    assert.deepEqual((await callbackFixture(query, recoveryHash)).navigations, ["/account/reset-password"]);
  }
});
test("invalid recovery cannot reuse an unrelated stored session or enter the dashboard", async () => {
  const result = await callbackFixture("?dancr_reset=1&role=dancer", recoveryHash, false);
  assert.deepEqual(result.navigations, ["/account/reset-password?error=expired"]);
  assert.deepEqual(result.writes, []);
});
test("recovery with no tokens opens the expired-link state", async () => {
  assert.deepEqual((await callbackFixture("?type=recovery", "")).navigations, ["/account/reset-password?error=expired"]);
});
test("ordinary dancer confirmation shows success before automatically continuing", async () => {
  const result = await callbackFixture("?role=dancer&dancr_confirm=1", recoveryHash.replace("recovery", "signup"));
  assert.deepEqual(result.navigations, []);
  assert.equal(result.elements.emailConfirmation.hidden, false);
  result.continueAutomatically();
  assert.deepEqual(result.navigations, [result.elements.emailConfirmationContinue.href]);
});

const formSource = readFileSync(new URL("../app/account/reset-password/ResetPasswordClient.tsx", import.meta.url), "utf8");
const passwordPolicy = compile(readFileSync(new URL("../src/lib/dancr/password-policy.ts", import.meta.url), "utf8"), {});
function formFixture({ succeeds = true, storedSession = session, search = "", getStatus = 200, networkFailure = false, hang = false, afterSessionRead, otherSessionsRevoked, role = "dancer", passwordSetupComplete = false, savedSetupComplete = true, verifiedEmail = 'confirmed@example.test' } = {}) {
  const states = [], effects = [], calls = [];
  let index = 0;
  const refs = [];
  let refIndex = 0;
  const component = compile(formSource, {
    "@/src/lib/dancr/password-policy": passwordPolicy,
    "@/app/components/PasswordRequirements": { PasswordRequirements: () => null },
    "@/app/components/PasswordField": { PasswordField: () => null },
    "@/src/lib/dancr/vip-entry": vipEntry,
    "./VipPasswordSetup": { default: 'vip-password-setup' },
    react: {
      useState: (initial) => { const slot = index++; if (!(slot in states)) states[slot] = initial; return [states[slot], (value) => { states[slot] = value; }]; },
      useRef: (initial) => refs[refIndex++] ||= { current: initial },
      useEffect: (effect) => effects.push(effect),
    },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "@/src/lib/dancr/browser-session": {
      readBrowserAuthSession: () => {
        const captured = storedSession;
        storedSession = afterSessionRead?.(captured) ?? storedSession;
        return captured;
      }, persistRefreshedBrowserAuthSession() {},
      isCurrentBrowserSession: expected => storedSession?.accessToken === expected?.accessToken && storedSession?.refreshToken === expected?.refreshToken,
    },
  }, {
    AbortController, setTimeout: hang ? (fn) => setTimeout(fn, 0) : setTimeout, clearTimeout,
    window: { location: { search } },
    fetch: async (_url, options) => {
      calls.push(options);
      if (networkFailure) throw new Error("Network unavailable");
      if (hang) return new Promise((_resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true }));
      const status = options.method === "PATCH" ? (succeeds ? 200 : 400) : getStatus;
      return { status, ok: status === 200, json: async () => ({ ok: status === 200, account: { role, id: storedSession?.account?.id, accountState: 'active', displayName: 'Jordan' }, verifiedEmail, error: "Update rejected", otherSessionsRevoked, passwordSetupComplete: options.method === "PATCH" ? savedSetupComplete : passwordSetupComplete }) };
    },
  }).default;
  const render = () => { index = 0; refIndex = 0; return component(); };
  const find = (node, type) => {
    if (!node || typeof node !== "object") return null;
    if (node.type === type) return node;
    for (const child of [node.props?.children].flat(Infinity)) { const match = find(child, type); if (match) return match; }
    return null;
  };
  return { states, effects, calls, render, find, setSession: next => { storedSession = next; } };
}
async function readyForm(options) {
  const fixture = formFixture(options);
  fixture.render(); fixture.effects[0]();
  await new Promise((resolve) => setImmediate(resolve));
  return fixture;
}

test("a verified guest returns to the VIP invitation after reset; other roles keep their dashboard", async () => {
  const destination = '/vip/invite/vip_' + 'a'.repeat(48);
  for (const role of ['customer', 'dancer']) {
    const fixture = await readyForm({ role, search: '?return_to=' + encodeURIComponent(destination) });
    fixture.states[1] = fixture.states[2] = 'New1!test-password';
    await fixture.find(fixture.render(), 'form').props.onSubmit({ preventDefault() {} });
    const link = fixture.find(fixture.render(), 'a');
    assert.equal(link.props.href, role === 'customer' ? destination : '/dashboard/dancer');
  }
});
test("reset page verifies its session and waits for explicit password submission", async () => {
  const fixture = await readyForm();
  assert.equal(fixture.states[0], "ready");
  assert.equal(fixture.calls.length, 1);
  assert.notEqual(fixture.calls[0].method, "PATCH");
  assert.ok(fixture.find(fixture.render(), "form"));
});
test("verified VIP email and invitation pass directly into the combined password and activation form", async () => {
  const destination = '/vip/invite/vip_' + 'b'.repeat(48);
  const fixture = await readyForm({ role: 'customer', storedSession: { ...session, account: { id: 'verified-guest', role: 'customer', email: 'stale@example.test' } }, search: '?setup=1&return_to=' + encodeURIComponent(destination) });
  assert.equal(fixture.find(fixture.render(), 'h1').props.children, 'Create your VIP account');
  assert.equal(fixture.find(fixture.render(), 'span').props.children, 'Private access');
  assert.equal(fixture.find(fixture.render(), 'a').props.children, 'Back to invitation');
  assert.equal(fixture.find(fixture.render(), 'a').props.href, destination);
  const setup = fixture.find(fixture.render(), 'vip-password-setup');
  assert.equal(setup.props.account.email, 'confirmed@example.test'); assert.equal(setup.props.account.id, 'verified-guest');
  assert.equal(setup.props.account.passwordSetupComplete, false); assert.equal(setup.props.invitationPath, destination);
  assert.equal(fixture.calls.length, 1);
});
test("reopened setup links retain the saved password state without repeating email confirmation", async () => {
  const destination = '/vip/invite/vip_' + 'c'.repeat(48);
  const fixture = await readyForm({ role: 'customer', storedSession: { ...session, account: { id: 'verified-guest', role: 'customer' } }, passwordSetupComplete: true, search: '?setup=1&return_to=' + encodeURIComponent(destination) });
  const setup = fixture.find(fixture.render(), 'vip-password-setup');
  assert.equal(setup.props.account.passwordSetupComplete, true); assert.equal(setup.props.account.passwordLoginComplete, false);
  assert.equal(fixture.calls.length, 1);
});

test('unconfirmed accounts cannot use a URL email or stored email to enter VIP setup', async () => {
  const fixture = await readyForm({ role: 'customer', storedSession: { ...session, account: { id: 'verified-guest', role: 'customer', email: 'stored@example.test' } }, verifiedEmail: '', search: '?setup=1&return_to=' + encodeURIComponent('/vip/invite/vip_' + 'c'.repeat(48)) + '&email=forged@example.test' });
  assert.equal(fixture.states[0], 'unavailable'); assert.equal(fixture.find(fixture.render(), 'vip-password-setup'), null);
});
test("a saved password with unconfirmed setup stays retryable instead of falsely reporting completion", async () => {
  const fixture = await readyForm({ role: 'customer', savedSetupComplete: false, search: '?setup=1&return_to=/vip' });
  fixture.states[1] = fixture.states[2] = 'New1!test-password';
  await fixture.find(fixture.render(), 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(fixture.states[0], 'ready');
  assert.match(fixture.states[3], /password was saved.*couldn’t confirm setup/);
  assert.equal(fixture.states[1], 'New1!test-password');
  assert.equal(fixture.states[4], false);
});
test("expired setup links keep their invitation without verifying an unrelated session", async () => {
  const destination = '/vip/invite/vip_' + 'd'.repeat(48);
  const fixture = await readyForm({ search: '?setup=1&error=expired&return_to=' + encodeURIComponent(destination) });
  assert.equal(fixture.states[0], 'expired');
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.find(fixture.render(), 'a').props.href, destination);
  assert.match(JSON.stringify(fixture.render()), /Open Confirm email in your VIP confirmation email/);
  assert.doesNotMatch(JSON.stringify(fixture.render()), /Finish password setup|Send password setup link/);
});
test("normal password resets still let completed guests replace a forgotten password", async () => {
  const fixture = await readyForm({ role: 'customer', passwordSetupComplete: true, search: '?return_to=/vip' });
  assert.equal(fixture.find(fixture.render(), 'h1').props.children, 'Reset your password');
  assert.ok(fixture.find(fixture.render(), 'form'));
  assert.equal(fixture.states[0], 'ready');
});
test("mismatched passwords cannot be submitted", async () => {
  const fixture = await readyForm();
  fixture.states[1] = "New1!password"; fixture.states[2] = "different-password";
  await fixture.find(fixture.render(), "form").props.onSubmit({ preventDefault() {} });
  assert.equal(fixture.calls.length, 1);
  assert.match(fixture.states[3], /do not match/);
});
for (const succeeds of [true, false]) test(`password form ${succeeds ? "shows success only after saving" : "stays open when saving fails"}`, async () => {
  const fixture = await readyForm({ succeeds });
  fixture.states[1] = fixture.states[2] = "New1!test-password";
  await fixture.find(fixture.render(), "form").props.onSubmit({ preventDefault() {} });
  assert.equal(fixture.calls[1].method, "PATCH");
  assert.equal(fixture.calls[1].headers.authorization, "Bearer test-access");
  assert.equal(fixture.states[0], succeeds ? "complete" : "ready");
  if (succeeds) assert.equal(fixture.states[1], "");
});
test("expired reset links do not use an already signed-in account", async () => {
  const fixture = await readyForm({ search: "?error=expired" });
  assert.equal(fixture.states[0], "expired");
  assert.equal(fixture.calls.length, 0);
});

test("fragment confirmation uses the verified account role instead of an email redirect hint", async () => {
  const result = await callbackFixture("?role=customer", recoveryHash.replace("recovery", "email_change"));
  assert.match(result.elements.emailConfirmationContinue.href, /^\/dashboard\/dancer\?/);
  result.continueAutomatically();
  assert.match(result.navigations[0], /^\/dashboard\/dancer\?/);
});

for (const role of ["customer", "dancer", "venue"]) test(`invalid ${role} confirmation cannot claim success or open a dashboard`, async () => {
  const result = await callbackFixture(`?role=${role}`, "#access_token=invalid&refresh_token=invalid&type=signup", false);
  assert.deepEqual(result.navigations, []);
  assert.equal(result.elements.confirmationError.hidden, false);
});

for (const status of [429, 500, 503]) test(`callback outage ${status} preserves existing sessions and shows a recovery message`, async () => {
  const result = await callbackFixture("?type=recovery", recoveryHash, false, { status });
  assert.deepEqual(result.navigations, []);
  assert.deepEqual(result.writes, []);
  assert.equal(result.elements.temporaryError.hidden, false);
});

test("callback network failure does not invalidate an existing session", async () => {
  const result = await callbackFixture("?type=recovery", recoveryHash, false, { networkFailure: true });
  assert.equal(result.elements.temporaryError.hidden, false);
  assert.deepEqual(result.writes, []);
});

test("callback storage failure stops navigation and explains how to recover", async () => {
  const result = await callbackFixture("?type=recovery", recoveryHash, true, { storageBlocked: true });
  assert.deepEqual(result.navigations, []);
  assert.match(result.elements.temporaryErrorMessage.textContent, /Allow site storage/);
});

test("callback cannot save a session when the current sign-in cannot be read", async () => {
  const result = await callbackFixture("?type=recovery", recoveryHash, true, { storageReadBlocked: true });
  assert.deepEqual(result.navigations, []);
  assert.deepEqual(result.writes, []);
  assert.match(result.elements.temporaryErrorMessage.textContent, /Allow site storage/);
});

for (const getStatus of [429, 500, 503]) test(`reset form distinguishes temporary ${getStatus} failure from expiration`, async () => {
  const fixture = await readyForm({ getStatus });
  assert.equal(fixture.states[0], "unavailable");
  assert.ok(fixture.find(fixture.render(), "button"));
  assert.equal(fixture.calls.length, 1);
});

for (const getStatus of [401, 403]) test(`reset form treats ${getStatus} as an invalid session`, async () => {
  assert.equal((await readyForm({ getStatus })).states[0], "expired");
});

test("reset session network failure offers retry without a password mutation", async () => {
  const fixture = await readyForm({ networkFailure: true });
  assert.equal(fixture.states[0], "unavailable");
  assert.equal(fixture.calls.length, 1);
});

test("hanging reset-session fetch is aborted and exits loading", async () => {
  const fixture = await readyForm({ hang: true });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fixture.calls[0].signal.aborted, true);
  assert.equal(fixture.states[0], "unavailable");
  assert.equal(fixture.calls.length, 1);
});

test("switching accounts after opening recovery cannot change the new account password", async () => {
  const fixture = await readyForm();
  fixture.setSession({ accessToken: "other-access", refreshToken: "other-refresh", account: { role: "customer" } });
  fixture.states[1] = fixture.states[2] = "New1!password";
  await fixture.find(fixture.render(), "form").props.onSubmit({ preventDefault() {} });
  assert.equal(fixture.states[0], "expired");
  assert.equal(fixture.calls.length, 1);
});

const firstAccountSession = { ...session, account: { id: "recovery-account", role: "dancer" } };
const secondAccountSession = { accessToken: "other-access", refreshToken: "other-refresh", account: { id: "different-account", role: "customer" } };

test("reset verification sends the captured session even when another tab changes storage before headers are built", async () => {
  let switched = false;
  const fixture = await readyForm({ storedSession: firstAccountSession, afterSessionRead: () => {
    if (switched) return;
    switched = true;
    return secondAccountSession;
  } });
  assert.equal(fixture.calls.length, 1);
  assert.equal(fixture.calls[0].headers.authorization, "Bearer test-access");
  assert.equal(fixture.calls[0].headers["x-dancr-refresh-token"], "test-refresh");
  assert.equal(fixture.states[0], "expired");
});

test("password submission cannot take a different account's credentials from a second storage read", async () => {
  let armed = false;
  const fixture = await readyForm({ storedSession: firstAccountSession, afterSessionRead: () => {
    if (!armed) return;
    armed = false;
    return secondAccountSession;
  } });
  fixture.states[1] = fixture.states[2] = "New1!password";
  const form = fixture.find(fixture.render(), "form");
  armed = true;
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(fixture.calls.length, 2);
  assert.equal(fixture.calls[1].headers.authorization, "Bearer test-access");
  assert.equal(fixture.calls[1].headers["x-dancr-refresh-token"], "test-refresh");
  assert.equal(fixture.states[0], "expired");
});

for (const otherSessionsRevoked of [true, false]) test(`confirmed password success retains the other-session revocation result: ${otherSessionsRevoked}`, async () => {
  const fixture = await readyForm({ storedSession: firstAccountSession, otherSessionsRevoked });
  fixture.states[1] = fixture.states[2] = "New1!password";
  await fixture.find(fixture.render(), "form").props.onSubmit({ preventDefault() {} });
  assert.equal(fixture.states[0], "complete");
  assert.equal(fixture.states[1], "");
  assert.equal(fixture.states[2], "");
  assert.equal(fixture.calls.filter(call => call.method === "PATCH").length, 1);
  const rendered = JSON.stringify(fixture.render());
  if (otherSessionsRevoked) assert.doesNotMatch(rendered, /could not confirm that your other sessions were signed out/i);
  else assert.match(rendered, /could not confirm that your other sessions were signed out/i);
});
