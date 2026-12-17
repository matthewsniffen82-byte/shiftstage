import * as vipEntry from '../src/lib/dancr/vip-entry.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { compileVip, guest } from './helpers/vip-dashboard-fixture.mjs';
import * as accessTerms from '../src/lib/dancr/access-terms.ts';
import * as userTerms from '../src/lib/dancr/user-terms-version.ts';

// Focused component events with mocked responses; no browser or network.
function entryFixture({ shortcut = false, token = '', session = null, request = async () => ({ passwordSetupComplete: true, passwordLoginComplete: true, venues: [], venueId: '97000000-0000-4000-8000-000000000020' }), auth = {}, confirmation = {}, invitationExpiresAt = '2027-01-01' } = {}) {
  const slots = [], listeners = new Map(), calls = [], navigations = [], timers = new Map(); let timerId = 0;
  let cursor = 0, dirty = true, effects = [], tree, currentSession = session;
  const react = {
    useState(initial) {
      const i = cursor++; slots[i] ||= { value: initial };
      return [slots[i].value, next => { const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; } }];
    },
    useRef(initial) { return slots[cursor++] ||= { current: initial }; },
    useEffect(effect, deps) {
      const i = cursor++, previous = slots[i];
      if (!previous || deps.some((value, j) => !Object.is(value, previous.deps[j]))) {
        effects.push(() => { previous?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; });
      }
    },
  };
  const events = { addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: name => listeners.delete(name) };
  const document = { ...events, visibilityState: 'visible' };
  const window = { ...events, setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id), location: { origin: 'https://mydancr.test', assign: url => navigations.push(url), replace: url => navigations.push(url) } };
  const sessions = { DASHBOARD_SESSION_KEY: 'session', readSession: () => currentSession,
    requestDashboardJson: (url, options) => { calls.push({ url, options }); return request(url, options); }, revokeDashboardSession: async () => { currentSession = null; } };
  const Component = compileVip(shortcut ? 'app/dashboard/CustomerVipShortcut.tsx' : 'app/vip/VipClient.tsx', {
    '@/src/lib/browser-json': compileVip('src/lib/browser-json.ts', {}, {
      DOMException, setTimeout: window.setTimeout, clearTimeout: window.clearTimeout,
      fetch: async (url, options) => {
        calls.push({ url, options });
        const result = url === '/api/auth' ? auth : url === '/api/vip/confirmation' ? confirmation : { invitation: { venueName: 'Velvet Room', maskedEmail: 'g•••@example.test', expiresAt: invitationExpiresAt } };
        return { ok: result.ok !== false, json: async () => ({ ok: true, ...result }) };
      },
    }),
    '@/src/lib/dancr/vip-entry': vipEntry,
    '@/app/components/AccountTermsNotice': { __esModule: true, default: 'account-terms-notice' },
    '../components/DashboardCloseButton': { DashboardCloseButton: 'dashboard-close-button' },
    react, 'next/link': { __esModule: true, default: 'a' }, 'next/dynamic': { __esModule: true, default: () => 'vip-dashboard' },
    './dashboard-session': sessions, '@/app/dashboard/dashboard-session': sessions,
    '@/src/lib/dancr/access-terms': accessTerms,
    '@/src/lib/dancr/user-terms-version': userTerms,
    '@/app/components/PasswordField': { PasswordField: 'password-field' }, '@/app/components/PasswordRequirements': { PasswordRequirements: 'password-requirements' },
    '@/src/lib/dancr/browser-session': { BROWSER_AUTH_SESSION_KEY: 'session', captureBrowserAuthSessionGuard: () => { const original = currentSession; return () => currentSession === original; },
      persistBrowserAuthSession: value => { currentSession = value; return true; },
      rememberVipDashboard: (accountId, venueId) => {
        if (currentSession?.account?.id !== accountId) return false;
        currentSession = { ...currentSession, vipNavigation: { accountId, venueId } }; return true;
      } },
  }, { window, document, URL }).default;
  function render() {
    dirty = true;
    for (let i = 0; dirty && i < 25; i++) { dirty = false; cursor = 0; effects = []; tree = Component(shortcut ? { accountId: guest.id } : { token }); effects.forEach(run => run()); }
    assert.equal(dirty, false); return tree;
  }
  function nodes(node = tree) { return node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(nodes)] : []; }
  async function settle() {
    // Drain the request and body promises in both VM contexts before rendering each effect.
    for (let i = 0; i < 8; i++) {
      await new Promise(resolve => setImmediate(resolve));
      if (!dirty) break;
      render();
    }
  }
  render();
  return { calls, navigations, render, nodes, settle, stored: () => currentSession, html: () => renderToStaticMarkup(tree),
    event: (name, data = {}) => listeners.get(name)?.(data), session: value => { currentSession = value; },
    tick: () => { const callback = timers.values().next().value; timers.clear(); callback?.(); render(); },
    close: () => slots.forEach(slot => slot?.cleanup?.()),
  };
}

test('invitation timeout releases the pending screen and ignores late success', async () => {
  const ui = entryFixture({ token: 'private-invitation' });
  ui.tick(); await ui.settle();
  assert.equal(ui.calls.length, 1);
  assert.ok(ui.calls[0].options.signal.aborted);
  assert.match(ui.html(), /timed out/);
  assert.doesNotMatch(ui.html(), /Checking your private invitation|Velvet Room/);
  ui.close();
});

test('VIP entry uses its own sign-in; account creation is available only from an invitation', async () => {
  const entry = entryFixture(); await entry.settle();
  assert.match(entry.html(), /<span class="vip-eyebrow">Private access<\/span><h1>VIP sign in<\/h1>/);
  assert.match(entry.html(), /invited VIP account/);
  assert.doesNotMatch(entry.html(), /Create account|Set up your VIP account/); entry.close();
  const invite = entryFixture({ token: 'private-invitation' }); await invite.settle();
  assert.match(invite.html(), /You’re invited to <span class="vip-invited-club">Velvet Room<\/span>/);
  assert.match(invite.html(), /Already a member\? Use your MyDancr password\./);
  assert.match(invite.html(), /Sign in/);
  assert.match(invite.html(), /Create VIP account/); assert.equal(invite.nodes().some(n => n.type === "form"), false);
  invite.nodes().find(n => n.props.children === "Create VIP account").props.onClick(); invite.render();
  assert.doesNotMatch(invite.html(), /vip-auth-tabs/);
  assert.match(invite.html(), /Invited email/);
  assert.equal(invite.nodes().find(n => n.props.type === 'email').props.placeholder, 'you@example.com');
  assert.match(invite.html(), /We’ll send you a link to finish creating your account\./);
  invite.nodes().find(n => n.props.children === 'Back to VIP options').props.onClick(); invite.render();
  assert.match(invite.html(), /Create VIP account/);
  invite.close();
});

test('VIP and invitation sign-in omit the checklist even while typing and during recovery', async () => {
  for (const token of ['', 'private-invitation']) {
    const ui = entryFixture({ token }); await ui.settle();
    if (token) { ui.nodes().find(n => n.props.children === 'Sign in').props.onClick(); ui.render(); }
    const password = () => ui.nodes().find(node => node.type === 'password-field');
    const hasChecklist = () => ui.nodes().some(node => node.type === 'password-requirements');
    assert.equal(password().props.autoComplete, 'current-password');
    assert.equal(hasChecklist(), false);
    password().props.onChange({ target: { value: 'Ab1' } }); ui.render();
    assert.equal(password().props.value, 'Ab1');
    assert.equal(hasChecklist(), false);
    ui.nodes().find(node => node.props.children === 'Forgot password?').props.onClick(); ui.render();
    assert.equal(password(), undefined);
    assert.equal(hasChecklist(), false);
    ui.close();
  }
});

test('VIP recovery and return use text buttons and pause during sign-in', async () => {
  const ui = entryFixture(); await ui.settle();
  const help = () => ui.nodes().find(node => node.props?.className === 'vip-text-button');
  assert.equal(help().props.children, 'Forgot password?');
  assert.equal(help().props['data-dancr-action'], 'tertiary');
  help().props.onClick(); ui.render();
  assert.equal(help().props.children, 'Back to sign in');
  assert.equal(help().props['data-dancr-action'], 'tertiary');
  help().props.onClick(); ui.render();
  assert.ok(ui.nodes().some(node => node.type === 'password-field'));
  assert.equal(ui.calls.length, 0);
  ui.nodes().find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); ui.render();
  const submit = ui.nodes().find(node => node.props?.['data-sign-in-action']);
  assert.equal(submit.props['aria-busy'], true);
  assert.equal(submit.props.disabled, true);
  assert.equal(help().props.disabled, true);
  await ui.settle();
  assert.equal(help().props.disabled, false);
  ui.close();
});

test('dedicated VIP and invitation sign-in retain their navigation before the dashboard loads', async () => {
  for (const token of ['', 'vip_' + 'a'.repeat(48)]) {
    const ui = entryFixture({ token, auth: { account: guest, session: { accessToken: 'vip-session', refreshToken: 'vip-refresh' } } });
    await ui.settle();
    if (token) { ui.nodes().find(n => n.props.children === 'Sign in').props.onClick(); ui.render(); }
    ui.nodes().find(n => n.type === 'input' && n.props.type === 'email').props.onChange({ target: { value: guest.email } });
    ui.nodes().find(n => n.type === 'password-field').props.onChange({ target: { value: 'Valid1!password' } });
    ui.render();
    ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
    const body = JSON.parse(ui.calls.find(c => c.url === '/api/auth').options.body);
    assert.equal(body.loginArea, 'vip'); assert.equal(body.mode, 'login'); assert.equal(body.role, 'customer');
    assert.deepEqual(JSON.parse(JSON.stringify(ui.stored().vipNavigation)), { accountId: guest.id, returnTo: token ? '/vip/invite/' + token : '/vip' });
    assert.equal(ui.navigations.some(path => path.startsWith('/dashboard/customer')), false);
    if (!token) assert.ok(ui.nodes().some(n => n.type === 'vip-dashboard'));
    ui.close();
  }
});

test('VIP signup verifies the invited email before collecting any password', async () => {
  const ui = entryFixture({ token: 'private-invitation' }); await ui.settle();
  ui.nodes().find(n => n.props.children === 'Create VIP account').props.onClick(); ui.render();
  ui.nodes().find(n => n.type === 'input' && n.props.type === 'email').props.onChange({ target: { value: guest.email } });
  assert.equal(ui.nodes().some(n => n.type === 'password-field'), false); ui.render();
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  assert.equal(ui.calls.some(c => c.url === '/api/vip/confirmation' || c.url === '/api/auth'), false);
  assert.match(ui.html(), /Please read and accept the User Terms/);
  ui.nodes().find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } }); ui.render();
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  const body = JSON.parse(ui.calls.find(c => c.url === '/api/vip/confirmation').options.body);
  assert.equal(body.email, guest.email); assert.equal(body.action, 'start'); assert.equal(body.password, undefined);
  assert.equal(body.userTermsAccepted, true); assert.equal(body.userTermsVersion, userTerms.USER_TERMS_VERSION);
  assert.equal(body.token, 'private-invitation');
  assert.equal(ui.calls.some(c => c.url === '/api/auth'), false);
  assert.match(ui.html(), /Your invitation expires/); assert.match(ui.html(), /Resending doesn’t extend the deadline/); ui.close();
});

test('a fresh invitation uses email verification instead of repeating password signup for an existing guest', async () => {
  const ui = entryFixture({ token: 'private-invitation', auth: { ok: false, code: 'SIGN_IN_REQUIRED' }, invitationExpiresAt: null });
  await ui.settle();
  ui.nodes().find(n => n.props.children === 'Create VIP account').props.onClick(); ui.render();
  ui.nodes().find(n => n.type === 'input' && n.props.type === 'email').props.onChange({ target: { value: guest.email } });
  ui.nodes().find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } }); ui.render();
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  assert.match(ui.html(), /Check your email/);
  assert.match(ui.html(), /If this address matches your invitation/);
  assert.equal(ui.nodes().find(n => n.props.className === 'vip-email-address').props.children, guest.email);
  assert.ok(ui.nodes().some(n => n.type === 'svg' && n.props.className === 'vip-email-mark' && n.props['aria-hidden'] === 'true'));
  assert.match(ui.html(), /Tap <strong>Confirm email<\/strong> in the latest message/);
  assert.match(ui.html(), /Didn’t receive it\? Check your spam folder/);
  assert.doesNotMatch(ui.html(), /Your invitation stays available|Your invitation expires/);
  assert.doesNotMatch(ui.html(), /Sign in to continue|Unable to authenticate|Already chose a password/);
  assert.equal(ui.calls.filter(c => c.url === '/api/auth').length, 0);
  assert.equal(ui.calls.filter(c => c.url === '/api/vip/confirmation').length, 1);
  assert.equal(ui.navigations.length, 0);
  assert.match(ui.html(), /You’re invited to <span class="vip-invited-club">Velvet Room<\/span>/);
  const changeEmail = ui.nodes().find(n => n.props.children === 'Use a different email');
  assert.equal(changeEmail.props['data-dancr-action'], 'tertiary');
  changeEmail.props.onClick(); ui.render();
  assert.equal(ui.nodes().find(n => n.props.type === 'email').props.value, '');
  assert.equal(ui.nodes().find(n => n.props.type === 'checkbox').props.checked, false);
  assert.match(ui.html(), /Send confirmation link/);
  ui.close();
});

test('VIP email delivery failures keep the verification form available for retry', async () => {
  const ui = entryFixture({ token: 'private-invitation', confirmation: { ok: false, error: 'Email delivery is temporarily unavailable.' } }); await ui.settle();
  ui.nodes().find(n => n.props.children === 'Create VIP account').props.onClick(); ui.render();
  ui.nodes().find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } }); ui.render();
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  assert.match(ui.html(), /Confirm your email/); assert.match(ui.html(), /Email delivery is temporarily unavailable/);
  assert.doesNotMatch(ui.html(), /Sign in to continue|Check your email/);
  assert.equal(ui.calls.filter(c => c.url === '/api/vip/confirmation').length, 1); ui.close();
});

test('unfinished verified guests open the prefilled password form without clicking a setup link', async () => {
  const token = 'vip_' + 'a'.repeat(48);
  const ui = entryFixture({ token, session: { accessToken: 'verified', account: guest }, request: async () => ({ passwordSetupComplete: false }) });
  await ui.settle();
  assert.match(ui.html(), /Opening your password form/); assert.doesNotMatch(ui.html(), /Activate your VIP access|Finish password setup|Send password setup link|Set password &amp; continue/);
  assert.equal(ui.navigations.length, 1);
  const destination = new URL(ui.navigations[0], 'https://mydancr.test');
  assert.equal(destination.searchParams.get('return_to'), '/vip/invite/' + token);
  assert.equal(destination.searchParams.get('setup'), '1');
  assert.equal(ui.calls.some(c => c.options.method === 'PATCH' || c.url === '/api/vip/confirmation'), false); ui.close();
});

test('invitation choice, sign-in and signup never expose a separate password setup link', async () => {
  const token = 'vip_' + 'b'.repeat(48);
  const ui = entryFixture({ token }); await ui.settle();
  assert.doesNotMatch(ui.html(), /Finish password setup|Send password setup link/);
  ui.nodes().find(n => n.props.children === 'Sign in').props.onClick(); ui.render();
  assert.doesNotMatch(ui.html(), /Finish password setup|Send password setup link/);
  ui.nodes().find(n => n.props.children === 'Back to VIP options').props.onClick(); ui.render();
  ui.nodes().find(n => n.props.children === 'Create VIP account').props.onClick(); ui.render();
  assert.doesNotMatch(ui.html(), /Finish password setup|Send password setup link/);
  assert.match(ui.html(), /Send confirmation link/);
  assert.equal(ui.calls.some(c => c.url === '/api/vip/confirmation' || c.url === '/api/auth'), false);
  ui.close();
});

test('an interrupted password login resumes on the same prefilled form without another email', async () => {
  const token = 'vip_' + 'a'.repeat(48);
  const ui = entryFixture({ token, session: { accessToken: 'verified-email', account: guest },
    request: async () => ({ passwordSetupComplete: true, passwordLoginComplete: false }),
  });
  await ui.settle();
  assert.deepEqual(ui.navigations, [vipEntry.vipPasswordSetupPath('/vip/invite/' + token)]);
  assert.doesNotMatch(ui.html(), /Activate your VIP access|Send password setup link/);
  assert.deepEqual(ui.calls.map(c => c.url), ['/api/vip/invitation', '/api/account']); ui.close();
});

test('a delayed account check cannot redirect after the guest signs out', async () => {
  let resolve;
  const ui = entryFixture({ token: 'vip_' + 'a'.repeat(48), session: { accessToken: 'verified-email', account: guest }, request: () => new Promise(done => { resolve = done; }) });
  await ui.settle(); ui.session(null); ui.event('storage', { key: 'session' });
  resolve({ passwordSetupComplete: false }); await ui.settle();
  assert.deepEqual(ui.navigations, []); assert.match(ui.html(), /Create VIP account/); ui.close();
});

test('a failed account check can retry without asking for another email', async () => {
  let unavailable = true;
  const ui = entryFixture({ token: 'vip_' + 'a'.repeat(48), session: { accessToken: 'verified-email', account: guest },
    request: async () => { if (unavailable) throw new Error('Unavailable'); return { passwordSetupComplete: false }; },
  });
  await ui.settle(); assert.deepEqual(ui.navigations, []); assert.match(ui.html(), /couldn’t check your account/);
  unavailable = false; ui.nodes().find(n => n.props.children === 'Try again').props.onClick(); await ui.settle();
  assert.equal(ui.navigations.length, 1); assert.equal(ui.calls.some(c => c.url === '/api/vip/confirmation'), false); ui.close();
});

test('an existing signed-in guest activates an invitation without another account or password', async () => {
  const ui = entryFixture({ token: 'private-invitation', session: { accessToken: 'session-token', account: guest } }); await ui.settle();
  assert.match(ui.html(), /Name for the guest list/);
  for (const paragraph of accessTerms.VIP_ACCESS_PARAGRAPHS) assert.ok(ui.html().includes('<p>' + paragraph + '</p>'));
  assert.equal(ui.nodes().some(n => n.type === 'password-field'), false);
  ui.nodes().find(n => n.type === 'input').props.onChange({ target: { value: 'Jordan' } }); ui.render();
  assert.equal(ui.nodes().find(n => n.props.type === 'checkbox').props.checked, false);
  const consentLabel = ui.nodes().find(n => n.props.className === 'vip-terms-consent');
  assert.equal(renderToStaticMarkup(consentLabel).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&'), userTerms.VIP_USER_TERMS_CONSENT);
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  assert.equal(ui.calls.some(c => c.options.method === 'PATCH'), false);
  assert.match(ui.html(), /Please read and accept/);
  ui.nodes().find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } }); ui.render();
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  const acceptance = ui.calls.find(c => c.options.method === 'PATCH');
  assert.equal(JSON.parse(acceptance.options.body).termsAccepted, true);
  assert.equal(JSON.parse(acceptance.options.body).termsVersion, accessTerms.ACCESS_TERMS_VERSION);
  assert.equal(JSON.parse(acceptance.options.body).userTermsAccepted, true);
  assert.equal(JSON.parse(acceptance.options.body).userTermsVersion, userTerms.USER_TERMS_VERSION);
  assert.equal(JSON.parse(acceptance.options.body).name, 'Jordan'); assert.deepEqual(ui.navigations, ['/vip?venueId=97000000-0000-4000-8000-000000000020#vip-plan']);
  assert.deepEqual(ui.stored().vipNavigation, { accountId: guest.id, venueId: '97000000-0000-4000-8000-000000000020' });
  assert.equal(ui.calls.some(c => c.url === '/api/auth'), false); ui.close();
});

test('VIP acceptance resets when the signed-in account changes', async () => {
  const ui = entryFixture({ token: 'private-invitation', session: { accessToken: 'session-token', account: guest } }); await ui.settle();
  ui.nodes().find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } }); ui.render();
  ui.session({ accessToken: 'different-token', account: { ...guest, id: 'other-guest' } });
  ui.event('storage', { key: 'session' }); await ui.settle();
  assert.equal(ui.nodes().find(n => n.props.type === 'checkbox').props.checked, false);
  ui.close();
});

test('VIP password recovery asks only for email and uses the password-reset callback', async () => {
  const ui = entryFixture({ token: 'private-invitation', auth: { message: 'Check your email for a reset link.' } }); await ui.settle();
  ui.nodes().find(n => n.props.children === 'Sign in').props.onClick(); ui.render();
  ui.nodes().find(n => n.type === 'input' && n.props.type === 'email').props.onChange({ target: { value: guest.email } });
  ui.nodes().find(n => n.props.children === 'Forgot password?').props.onClick(); await ui.settle();
  assert.match(ui.html(), /send you a link to choose a new password/);
  assert.doesNotMatch(ui.html(), /existing password|Create account/);
  assert.equal(ui.nodes().some(n => n.type === 'password-field'), false);
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  const body = JSON.parse(ui.calls.find(c => c.url === '/api/auth').options.body);
  assert.equal(body.mode, 'reset_password'); assert.equal(body.role, 'customer'); assert.equal(body.email, guest.email);
  const callback = new URL(body.emailRedirectTo);
  assert.equal(callback.searchParams.get('type'), 'recovery'); assert.equal(callback.searchParams.get('return_to'), '/account/reset-password');
  assert.match(ui.html(), /Check your email/); assert.equal(callback.searchParams.get("vip_return_to"), "/vip/invite/private-invitation");
  assert.match(ui.html(), /send a reset link/);
  assert.doesNotMatch(ui.html(), /Confirm email|Your invitation expires/);
  ui.nodes().find(n => n.props.children === 'Use a different email').props.onClick(); ui.render();
  assert.match(ui.html(), /Send reset link/);
  assert.equal(ui.nodes().find(n => n.props.type === 'email').props.value, '');
  ui.close();
});

test('the lounge shortcut requires confirmed access and disappears after revocation or a failed refresh', async () => {
  let result = { venues: [{ id: 'venue' }] }, fail = false;
  const ui = entryFixture({ shortcut: true, session: { accessToken: 'token', account: guest }, request: async () => { if (fail) throw new Error('Unavailable'); return result; } });
  assert.equal(ui.render(), null); await ui.settle(); assert.match(ui.html(), /VIP Lounge/);
  assert.equal(ui.calls[0].url, '/api/vip?view=account'); assert.equal(ui.calls[0].options.cache, 'no-store');
  result = { venues: [] }; ui.event('visibilitychange'); await ui.settle(); assert.equal(ui.html(), '');
  result = { venues: [{ id: 'venue' }] }; ui.event('visibilitychange'); await ui.settle(); assert.match(ui.html(), /VIP Lounge/);
  fail = true; ui.event('visibilitychange'); await ui.settle(); assert.equal(ui.html(), ''); ui.close();
});

test('a delayed VIP lookup cannot show a shortcut after the guest signs out or changes account', async () => {
  let resolve;
  const ui = entryFixture({ shortcut: true, session: { accessToken: 'token', account: guest }, request: () => new Promise(done => { resolve = done; }) });
  ui.session({ accessToken: 'other-token', account: { ...guest, id: 'different-guest' } });
  resolve({ venues: [{ id: 'venue' }] }); await ui.settle(); assert.equal(ui.html(), '');
  ui.session(null); ui.event('storage', { key: 'session' }); await ui.settle(); assert.equal(ui.html(), '');
  assert.equal(ui.calls.length, 1); ui.close();
});

test('signup shows a dedicated verification step and throttles repeated setup links', async () => {
  const token = 'vip_' + 'a'.repeat(48);
  const ui = entryFixture({ token }); await ui.settle();
  ui.nodes().find(n => n.props.children === 'Create VIP account').props.onClick(); ui.render();
  ui.nodes().find(n => n.props.type === 'email').props.onChange({ target: { value: guest.email } });
  ui.nodes().find(n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } }); ui.render();
  ui.nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await ui.settle();
  assert.match(ui.html(), /Check your email/); assert.equal(ui.nodes().some(n => n.type === 'form'), false);
  const resend = () => ui.nodes().find(n => n.props.className === 'vip-primary');
  assert.equal(resend().props.disabled, true); resend().props.onClick(); await ui.settle();
  assert.equal(ui.calls.filter(c => c.url === '/api/vip/confirmation').length, 1);
  for (let i = 0; i < 60; i++) ui.tick();
  assert.equal(resend().props.disabled, false); resend().props.onClick(); await ui.settle();
  const requests = ui.calls.filter(c => c.url === '/api/vip/confirmation'); assert.equal(requests.length, 2);
  const body = JSON.parse(requests[1].options.body);
  assert.deepEqual(body, { token, email: guest.email, action: 'start', userTermsAccepted: true, userTermsVersion: userTerms.USER_TERMS_VERSION }); assert.equal(resend().props.disabled, true);
  const signIn = ui.nodes().find(n => n.props.children === 'Sign in instead');
  assert.equal(signIn.props['data-dancr-action'], 'secondary');
  signIn.props.onClick(); ui.render();
  assert.equal(ui.nodes().find(n => n.props.type === 'email').props.value, guest.email);
  assert.equal(ui.nodes().find(n => n.type === 'password-field').props.value, ''); ui.close();
});
