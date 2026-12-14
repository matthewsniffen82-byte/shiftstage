import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const events = readFileSync('src/live-shell/app/24-events.js', 'utf8');
const helpers = readFileSync('src/live-shell/app/14-set-venue-auth-mode.js', 'utf8');
const shell = readFileSync('src/live-shell/shell.html', 'utf8');
const popup = helpers.match(/    function showSignupEmailConfirmation\(email\) \{[\s\S]*?\n    \}/)[0];

function fixture(role) {
  const formId = role === 'dancer' ? 'dancerSignupForm' : 'authForm';
  const handlerSource = events.match(new RegExp(`document\\.getElementById\\("${formId}"\\)\\.addEventListener\\("submit"[\\s\\S]*?\\n    \\}\\);`))[0];
  let handler, resolve, reject, opens = 0, cooldowns = 0;
  let request = new Promise((yes, no) => { resolve = yes; reject = no; });
  const statuses = [], toasts = [], requests = [], attributes = new Map();
  const submit = { textContent: 'Create account', disabled: false, setAttribute: (k, v) => attributes.set(k, v), removeAttribute: k => attributes.delete(k) };
  const recipient = { textContent: '' };
  const dialog = { open: false, showModal() { this.open = true; opens++; } };
  const nodes = {
    [formId]: { addEventListener: (_event, fn) => { handler = fn; } }, authSubmit: submit,
    dancerEmail: { value: 'signup@example.test' }, customerEmail: { value: 'signup@example.test' },
    dancerPassword: { value: 'Example1!password' }, dancerConfirmPassword: { value: 'Example1!password' }, customerPassword: { value: 'Example1!password' }, customerConfirmPassword: { value: 'Example1!password' },
    customerTermsAccepted: { checked: true, dataset: { termsVersion: 'current' } }, customerEmailOptIn: { checked: false, dataset: {} },
    customerFollowEmailOptIn: { checked: false },
    signupEmailConfirmation: dialog, signupEmailConfirmationRecipient: recipient,
  };
  vm.runInNewContext(`${popup}\n${handlerSource}`, {
    document: { getElementById: id => nodes[id] }, authMode: 'signup', isCustomerLoggedIn: false,
    citySelect: { value: 'Las Vegas' }, pendingAccountAuthReturnTo: '', updateAccountHeader() {},
    saveAuthResume: () => '/auth/callback', requestAuth: payload => { requests.push(payload); return request; },
    setDancerSignupStatus: value => statuses.push(value), setCustomerAuthStatus: value => statuses.push(value),
    showToast: value => toasts.push(value), friendlyAuthErrorMessage: value => value,
    startConfirmationResendCooldown: () => { cooldowns++; },
  });
  return { dialog, recipient, submit, statuses, attributes, toasts, requests,
    get opens() { return opens; }, get cooldowns() { return cooldowns; },
    send: () => handler({ preventDefault() {}, submitter: submit }),
    succeed: () => resolve({ requiresEmailConfirmation: true }), fail: () => reject(new Error('Unable to send confirmation.')),
    resend() { dialog.open = false; request = Promise.resolve({ requiresEmailConfirmation: true }); return this.send(); },
  };
}

for (const role of ['dancer', 'customer']) {
  test(`${role} confirmation opens a persistent popup after success and again after resend`, async () => {
    const ui = fixture(role), sending = ui.send();
    assert.equal(ui.opens, 0); assert.equal(ui.submit.disabled, true);
    ui.succeed(); await sending;
    assert.equal(ui.statuses.at(-1), 'Confirmation sent');
    assert.equal(ui.dialog.open, true); assert.equal(ui.opens, 1);
    assert.equal(ui.recipient.textContent, 'Sent to signup@example.test');
    assert.equal(ui.toasts.length, 0); assert.equal(ui.cooldowns, 1);
    assert.equal(ui.attributes.has('aria-busy'), false);
    if (role === 'customer') {
      assert.equal(ui.requests[0].customerEmailOptIn, false);
      assert.equal(ui.requests[0].customerFollowEmailOptIn, false);
      assert.ok(!Object.keys(ui.requests[0]).some(key => /^customer(?:Venue|Share)/.test(key)));
    }
    await ui.resend(); assert.equal(ui.opens, 2); assert.equal(ui.cooldowns, 2);
  });
  test(`${role} send failure keeps the form retryable without showing a success popup`, async () => {
    const ui = fixture(role), sending = ui.send(); ui.fail(); await sending;
    assert.equal(ui.opens, 0); assert.equal(ui.cooldowns, 0);
    assert.equal(ui.statuses.at(-1), 'Unable to send confirmation.');
    assert.equal(ui.submit.disabled, false); assert.equal(ui.submit.textContent, 'Create account');
  });
}

test('the native confirmation dialog has an accessible title, instructions and an explicit dismiss action', () => {
  const dialog = shell.match(/<dialog id="signupEmailConfirmation"[\s\S]*?<\/dialog>/)[0];
  assert.match(dialog, /aria-labelledby="signupEmailConfirmationTitle"/);
  assert.match(dialog, /aria-describedby="signupEmailConfirmationRecipient signupEmailConfirmationInstructions"/);
  assert.match(dialog, />Check your email<\/h2>/);
  assert.match(dialog, /<strong>Confirm email<\/strong>/);
  assert.match(dialog, /<form method="dialog">[\s\S]*?autofocus>Got it<\/button>/);
  assert.doesNotMatch(popup, /setTimeout|innerHTML/);
});

for (const role of ['customer', 'dancer']) {
  test(role + ' can resend after the countdown or immediately correct the email', () => {
    const controls = readFileSync('src/live-shell/app/23-events.js', 'utf8');
    const nodes = {};
    const node = id => nodes[id] ??= { dataset: {}, addEventListener(name, fn) { this[name] = fn; } };
    const dialog = node('signupEmailConfirmation');
    dialog.close = () => { dialog.open = false; };
    const resend = node('signupResend');
    const email = node(role + 'Email');
    const submit = {};
    let submissions = 0, tick;
    const form = email.form = submit.form = {
      id: role === 'customer' ? 'authForm' : 'dancerSignupForm',
      dataset: {},
      querySelector: selector => selector.startsWith('input') ? email : submit,
      requestSubmit(button) { assert.equal(button, submit); submissions++; },
    };
    nodes[form.id] = form;
    email.value = 'first@example.test';
    email.focus = () => { email.focused = true; };
    email.select = () => { email.selected = true; };
    const context = vm.createContext({
      document: { getElementById: node }, window: { setInterval(fn) { tick = fn; return 1; }, clearInterval() { tick = null; } },
      confirmationResendTimers: new Map(), authMode: 'signup', setCustomerAuthStatus() {}, setDancerSignupStatus() {},
    });
    vm.runInContext(helpers.slice(helpers.indexOf('    function stopConfirmationResendCooldown'), helpers.indexOf('    function openFreshCustomerSignup')), context);
    vm.runInContext(controls.slice(controls.indexOf('    const signupConfirmation ='), controls.indexOf('    document.querySelectorAll("[data-password-toggle]")')), context);
    context.startConfirmationResendCooldown(submit);
    assert.equal(resend.disabled, true);
    assert.equal(submit.disabled, true);
    assert.equal(dialog.dataset.formId, form.id);
    for (let second = 0; second < 59; second++) tick();
    assert.equal(resend.disabled, true);
    tick();
    assert.equal(resend.disabled, false);
    resend.click();
    assert.equal(submissions, 1);

    context.startConfirmationResendCooldown(submit);
    node('signupChangeEmail').click();
    assert.ok(email.focused && email.selected);
    email.input();
    assert.equal(submit.disabled, true);
    email.value = 'corrected@example.test';
    email.input();
    assert.equal(tick, null);
    assert.equal(submit.disabled, false);
    assert.equal(submit.textContent, role === 'customer' ? 'Create guest account' : 'Create dancer account');
    assert.equal(submissions, 1);
  });
}
