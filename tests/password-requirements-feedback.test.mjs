import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as policy from '../src/lib/dancr/password-policy.ts';

const require = createRequire(import.meta.url);
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const shell = read('src/live-shell/shell.html');
const authFile = 'src/live-shell/app/14-set-venue-auth-mode.js';
const script = file => ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const functionSource = (file, name) => script(file).statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)?.getText();
const inputs = ['customerPassword', 'venueLoginPassword', 'venueRequestPassword', 'dancerPassword', 'dancerAccountPassword', 'customerAccountPassword', 'adminPassword'];
const checklists = [...shell.matchAll(/<ul([^>]*data-password-requirements="([^"]+)"[^>]*)>([\s\S]*?)<\/ul>/g)]
  .map(match => ({ input: match[2], id: match[1].match(/\bid="([^"]+)"/)[1], labels: [...match[3].matchAll(/<li>([^<]+)<\/li>/g)].map(item => item[1]) }));

function events() {
  const listeners = new Map();
  return {
    addEventListener(name, listener) { const list = listeners.get(name) || []; list.push(listener); listeners.set(name, list); },
    emit(name) { for (const listener of listeners.get(name) || []) listener(); },
  };
}

// Isolated DOM event handlers with synthetic fields only. No browser or server.
function liveFixture(prefilled = {}) {
  const fields = new Map(), lists = [], tasks = [];
  for (const checklist of checklists) {
    fields.set(checklist.input, { ...events(), value: prefilled[checklist.input] || '', form: events() });
    const items = checklist.labels.map(textContent => {
      const classes = new Set(), attributes = {};
      return { textContent, attributes, classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); } },
        setAttribute(name, value) { attributes[name] = value; }, met: () => classes.has('is-met') };
    });
    lists.push({ dataset: { passwordRequirements: checklist.input }, items, querySelectorAll: () => items });
  }
  const window = { ...events(), setTimeout: callback => tasks.push(callback) };
  const context = vm.createContext({ window, document: { getElementById: id => fields.get(id), querySelectorAll: () => lists } });
  vm.runInContext(functionSource(authFile, 'updatePasswordRequirements'), context);
  const bindings = script('src/live-shell/app/23-events.js').statements.filter(node => {
    const text = node.getText();
    return text.startsWith('document.querySelectorAll("[data-password-requirements]")')
      || text === 'window.addEventListener("pageshow", updatePasswordRequirements);'
      || text === 'updatePasswordRequirements();';
  });
  assert.equal(bindings.length, 3);
  vm.runInContext(bindings.map(node => node.getText()).join('\n'), context);
  return { fields, lists, window, context, flush: () => tasks.splice(0).forEach(callback => callback()),
    result: id => lists.find(list => list.dataset.passwordRequirements === id).items.map(item => item.met()) };
}

test('homepage password checklists match the four rules and public sign-in starts without guidance', () => {
  assert.deepEqual(checklists.map(list => list.input).sort(), [...inputs].sort());
  const primary = [...shell.matchAll(/<input\b[^>]*type="password"[^>]*>/g)].map(match => match[0])
    .filter(input => !/autocomplete="one-time-code"|id="[^"]*[Cc]onfirm/.test(input));
  assert.equal(primary.length, inputs.length);
  for (const list of checklists) {
    assert.equal(list.labels.length, policy.PASSWORD_REQUIREMENTS.length);
    assert.deepEqual(list.labels, [...policy.PASSWORD_REQUIREMENTS]);
    const input = primary.find(input => input.includes('id="' + list.input + '"'));
    assert.ok(input);
    const existingPassword = input.includes('autocomplete="current-password"');
    assert.equal(input.includes('aria-describedby="' + list.id + '"'), !existingPassword, list.input);
    if (existingPassword) assert.match(shell.match(new RegExp('<ul[^>]*id="' + list.id + '"[^>]*>'))[0], /\bhidden\b/);
  }
  const css = read('src/live-shell/styles/base-styles-04-auth-role-grid.css');
  assert.match(css, /\[data-password-requirements\] li.is-met\s*\{\s*color: #4ade80/);
  assert.match(css, /\[data-password-requirements\] li.is-met::marker/);
});

test('switching to guest signup and back toggles password guidance and recovery links', () => {
  const { context, fields } = liveFixture();
  const input = fields.get('customerPassword');
  const attributes = new Map();
  input.setAttribute = (key, value) => attributes.set(key, value);
  input.removeAttribute = key => attributes.delete(key);
  context.document.querySelector = () => null;
  context.document.getElementById = id => {
    if (!fields.has(id)) fields.set(id, { closest: () => null });
    return fields.get(id);
  };
  context.confirmationResendTimers = new Map();
  context.stopConfirmationResendCooldown = () => {};
  vm.runInContext(functionSource(authFile, 'setCustomerAuthMode'), context);
  for (const mode of ['login', 'signup', 'login']) {
    context.setCustomerAuthMode(mode);
    const signup = mode === 'signup';
    for (const id of ['customerPasswordRequirements', 'guestTerms', 'customerSignupNote', 'customerTermsField', 'customerSignupChoices']) {
      assert.equal(fields.get(id).hidden, !signup, id);
    }
    for (const id of ['customerFollowEmailOptIn', 'customerEmailOptIn']) {
      assert.equal(fields.get(id).disabled, !signup, id);
      assert.equal(fields.get(id).checked, false, id);
    }
    assert.equal(attributes.get('aria-describedby'), signup ? 'customerPasswordRequirements' : undefined);
    assert.equal(attributes.get('minlength'), signup ? '6' : undefined);
    assert.equal(input.autocomplete, signup ? 'new-password' : 'current-password');
    for (const id of ['customerForgotPasswordBtn', 'customerForgotLoginBtn', 'vipSignInLink']) {
      assert.equal(fields.get(id).hidden, signup, id);
    }
  }
});

for (const id of inputs) test(id + ' highlights fulfilled rules and clears them again without affecting other fields', () => {
  const f = liveFixture();
  for (const password of ['', 'a', 'Ab', 'Ab1', 'Ab1!', 'Ab1!xy', 'abcdef', 'ABC123', 'Ab12  ', 'Ab12\u20acx', '']) {
    f.fields.get(id).value = password;
    f.fields.get(id).emit('input');
    assert.deepEqual(f.result(id), [...policy.passwordRequirementStatus(password)]);
    for (const item of f.lists.find(list => list.dataset.passwordRequirements === id).items) {
      assert.equal(item.attributes['aria-label'], (item.met() ? 'Met: ' : 'Not yet met: ') + item.textContent);
    }
    for (const other of inputs.filter(input => input !== id)) assert.deepEqual(f.result(other), [false, false, false, false]);
  }
});

test('prefilled, pasted, autofill change/focus, restored-page and reset values stay synchronized', () => {
  const f = liveFixture({ customerPassword: 'Ready1!' });
  assert.deepEqual(f.result('customerPassword'), [true, true, true, true]);
  for (const name of ['input', 'change', 'focus']) {
    f.fields.get('customerPassword').value = '';
    f.fields.get('customerPassword').emit(name);
    assert.deepEqual(f.result('customerPassword'), [false, false, false, false]);
    f.fields.get('customerPassword').value = 'Pasted1!';
    f.fields.get('customerPassword').emit(name);
    assert.deepEqual(f.result('customerPassword'), [true, true, true, true]);
  }
  f.fields.get('customerPassword').form.emit('reset');
  f.fields.get('customerPassword').value = '';
  f.flush();
  assert.deepEqual(f.result('customerPassword'), [false, false, false, false]);
  f.fields.get('adminPassword').value = 'Restored1!';
  f.window.emit('pageshow');
  assert.deepEqual(f.result('adminPassword'), [true, true, true, true]);
});

test('programmatic account password clears reset the checklist immediately', () => {
  const f = liveFixture({ dancerAccountPassword: 'Ready1!', customerAccountPassword: 'Ready1!' });
  vm.runInContext(functionSource('src/live-shell/app/03-submit-password-recovery-form.js', 'clearAccountCenterFields'), f.context);
  for (const role of ['customer', 'dancer']) {
    f.context.role = role;
    vm.runInContext('clearAccountCenterFields(role, "password")', f.context);
    assert.deepEqual(f.result(role + 'AccountPassword'), [false, false, false, false]);
  }
  for (const [file, name] of [
    ['src/live-shell/app/13-open-profile-modal.js', 'clearAuthFields'],
    [authFile, 'clearDancerSignupFields'],
    ['src/live-shell/app/18-keep-admin-approval-card-open.js', 'logoutAdminAccount'],
  ]) assert.match(functionSource(file, name), /updatePasswordRequirements\(\)/);
});

const compiled = {};
vm.runInNewContext(ts.transpileModule(read('app/components/PasswordRequirements.tsx'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, { exports: compiled, require: name => name === '@/src/lib/dancr/password-policy' ? policy : require(name) });

test('React checklist shows the same live green checks, accessible states, and reversals', () => {
  for (const password of ['', 'Ab1', 'Ab1!xy', 'abcdef', 'ABC123', 'Ab12\u20acx', '']) {
    const met = policy.passwordRequirementStatus(password);
    const html = renderToStaticMarkup(React.createElement(compiled.PasswordRequirements, { password }));
    assert.equal((html.match(/aria-label="Met:/g) || []).length, met.filter(Boolean).length);
    assert.equal((html.match(/aria-label="Not yet met:/g) || []).length, met.filter(value => !value).length);
    assert.equal((html.match(/color:var\(--dancr-color-success\)/g) || []).length, met.filter(Boolean).length);
    assert.equal((html.match(/\u2713/g) || []).length, met.filter(Boolean).length);
  }
});

test('shared React sign-in and signup forms only render requirements when creating a password', () => {
  for (const file of [
    'app/account/AccountClient.tsx', 'app/admin/AdminClient.tsx', 'app/venue-team/invite/[token]/VenueTeamInviteClient.tsx',
  ]) {
    assert.match(read(file), /mode === "signup" && \(\s*<>\s*<PasswordRequirements password=\{password\} \/>/, file);
  }
});

test('password setup, reset and change forms bind the checklist to the live password value', () => {
  for (const file of [
    'app/account/reset-password/VipPasswordSetup.tsx',
    'app/account/reset-password/ResetPasswordClient.tsx', 'app/vip/VipAccountPanel.tsx', 'app/dashboard/CustomerAccountPanel.tsx',
  ]) {
    const source = read(file);
    assert.match(source, /<PasswordRequirements password=\{password\} \/>/, file);
    assert.doesNotMatch(source, /!passwordSaved && <><PasswordRequirements/, file);
    assert.match(source, /setPassword\(event.target.value\)/, file);
  }
});
