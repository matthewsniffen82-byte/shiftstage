import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from "./helpers/dashboard-test-fs.mjs";
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadCustomerDashboard } from '../app/dashboard/customer-dashboard-loader.ts';
import { DASHBOARD_SESSION_KEY } from '../app/dashboard/dashboard-session.ts';
import * as deviceDeals from '../src/lib/dancr/customer-device-deals.ts';

const require = createRequire(import.meta.url);

const verifiedGuest = { id: 'customer-a', role: 'customer' };
function renderCustomerDashboard(initialState = {}, deviceSavedDeals = [], loading = false) {
  const source = readFileSync(new URL('../app/dashboard/DashboardClient.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  let stateIndex = 0;
  vm.runInNewContext(code, { exports, require: (name) => {
    if (name === 'react') return { ...React, useState: (value) => {
      const index = stateIndex++;
      return React.useState(index === 0 ? initialState : index === 1 ? loading : index === 3 ? deviceSavedDeals : value);
    } };
    if (name.endsWith('/customer-device-deals')) return deviceDeals;
    if (name.endsWith('/customer-night')) return require('../src/lib/dancr/customer-night.ts');
    if (name === './customer-dashboard-view') return require('../app/dashboard/customer-dashboard-view.ts');
    if (name === 'react/jsx-runtime') return require(name);
    if (name === 'next/link') return { default: ({ children, href }) => React.createElement('a', { href }, children) };
    if (name === 'next/dynamic') return { default: () => () => null };
    if (name.endsWith('/dashboard-help-scope')) return { DashboardHelpProvider: ({ children }) => children, useDashboardHelpArea() {} };
    if (name === './CustomerProfileViewer') return { CustomerProfileViewer: ({ children }) => children };
    return new Proxy(() => null, { get: (_target, key) => key === '__esModule' ? false : () => null });
  } });
  return renderToStaticMarkup(React.createElement(exports.default, { role: 'customer' })).replace(/<style>[\s\S]*?<\/style>/g, '');
}

test('a cached account, missing role or different role cannot show Guest controls', () => {
  for (const html of [renderCustomerDashboard({ account: verifiedGuest }, [], true), renderCustomerDashboard(),
    renderCustomerDashboard({ account: { role: 'venue', id: 'club' } }), renderCustomerDashboard({ account: { role: 'customer' } })]) {
    assert.doesNotMatch(html, /My Night|Guest|customer-dashboard-grid|customer-workspace-nav/);
  }
});

test('verified guests see their sections while saved data is loading', () => {
  const html = renderCustomerDashboard({ account: verifiedGuest });
  for (const section of ['My Night', 'Saved', 'Deals', 'Alerts', 'Account']) assert.ok(html.includes(section), section);
  assert.match(html, /Loading followed dancers/);
  assert.match(html, /Loading your saved deals/);
  assert.doesNotMatch(html, /venue-dashboard-loading-pill|No followed dancers yet|No saved club deals/);
});

test('an account timeout offers retry without exposing Guest content', () => {
  const html = renderCustomerDashboard({ error: "We couldn't refresh your account right now. Please try again." });
  assert.match(html, /Try again/);
  assert.doesNotMatch(html, /Guest|My Night|customer-workspace-nav|data-sign-in-action/);
});

test('an expired session still offers sign-in and hides protected dashboard sections', () => {
  const html = renderCustomerDashboard({ error: 'Your sign-in expired. Sign in again to continue.', signInRequired: true });
  assert.match(html, /<button[^>]*data-sign-in-action[^>]*>Sign in<\/button>/);
  assert.doesNotMatch(html, /Followed Dancers|Saved Club Deals/);
});

test('cached Agent access cannot expose the removed dashboard shortcut', () => {
  const html = renderCustomerDashboard({ account: verifiedGuest, agentAccess: { active: true } });
  assert.doesNotMatch(html, /dashboard\/agent|agent-dashboard-shortcut|Open agent dashboard/);
  assert.match(html, /My Night/);
});

test('a followed profile becoming unavailable retains its saved follow and removal control', () => {
  const html = renderCustomerDashboard({ account: verifiedGuest, saved: { follows: [{ dancerId: 'temporarily-unavailable', dancer: null }] } });
  assert.match(html, /Unavailable dancer/);
  assert.match(html, /Your follow is saved/);
  assert.match(html, />Unfollow<\/button>/);
  assert.doesNotMatch(html, /No followed dancers yet/);
});

const localBookmarks = deviceDeals.readDeviceSavedClubDeals({ getItem: key => key === 'dancrAuthSessionV1'
  ? JSON.stringify({ accessToken: 'test', account: { id: 'customer-a', role: 'customer' } }) : JSON.stringify([
  { id: 'nfc:club:one', venueId: 'club', dealId: 'one', venueName: 'Silver Circuit', title: 'Half-off admission' },
  { id: 'nfc:club:two', venueId: 'club', dealId: 'two', venueName: 'Neon Ember', title: 'Skip the line' },
]) });

for (const [label, state] of [
  ['empty account', { saved: { dealSaves: [] } }],
  ['account still loading', {}],
  ['saved activity unavailable', { savedError: 'Saved activity is temporarily unavailable.' }],
]) {
  test(`device bookmarks render in the dashboard with an ${label}`, () => {
    const html = renderCustomerDashboard({ account: verifiedGuest, ...state }, localBookmarks);
    assert.match(html, /Half-off admission/);
    assert.match(html, /Skip the line/);
    assert.equal((html.match(/Saved on this device/g) || []).length, 2);
    assert.match(html, /saved-deal-head[\s\S]*?<strong>2<\/strong>/);
    assert.match(html, /href="\/deals\/transportation\/one"/);
    assert.match(html, /href="\/deals\/transportation\/two"/);
    assert.doesNotMatch(html, /No saved Club Deals yet|No longer available/);
    if (!state.saved && !state.savedError) assert.match(html, /Loading followed dancers/);
    if (state.savedError) assert.match(html, /Account saves could not be loaded/);
  });
}

function setup(t) {
  const previousWindow = globalThis.window;
  globalThis.window = { localStorage: {
    getItem: (key) => key === DASHBOARD_SESSION_KEY ? JSON.stringify({ accessToken: 'test-token', refreshToken: 'test-refresh' }) : null,
    setItem() {},
  } };
  t.after(() => { globalThis.window = previousWindow; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ ok: true })));
  t.mock.method(console, 'warn', () => {});
}
const response = (data) => new Response(JSON.stringify({ ok: true, ...data }));

test('account and saved activity publish while support is still pending', async (t) => {
  setup(t);
  const controller = new AbortController();
  const updates = [];
  let savedReady;
  const ready = new Promise(resolve => { savedReady = resolve; });
  globalThis.fetch = async (path, { signal }) => {
    assert.ok(!String(path).startsWith('/api/agent/'), 'removed Agent dashboard must not load referral access');
    if (path === '/api/account') return response({ account: verifiedGuest });
    if (path === '/api/customer/saved') return response({ saved: { follows: [{ dancerId: 'test-dancer' }] } });
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  };
  const loading = loadCustomerDashboard(controller.signal, (panel, data) => {
    updates.push({ panel, data });
    if (panel === 'saved') savedReady();
  });
  await ready;
  assert.deepEqual(updates.map(update => update.panel), ['account', 'saved']);
  controller.abort();
  await assert.rejects(loading, { name: 'AbortError' });
  assert.equal(updates.length, 2);
});

test('saved activity failure leaves account available and reports an explicit panel error', async (t) => {
  setup(t);
  const updates = [];
  globalThis.fetch = async (path) => path === '/api/customer/saved'
    ? new Response(JSON.stringify({ ok: false, error: 'Saved activity is temporarily unavailable.' }), { status: 503 })
    : response(path === '/api/account' ? { account: verifiedGuest } : {});
  await loadCustomerDashboard(new AbortController().signal, (panel, data) => updates.push({ panel, data }));
  assert.ok(updates.some(update => update.panel === 'account'));
  assert.ok(updates.some(update => update.panel === 'savedError' && /temporarily unavailable/.test(update.data)));
  assert.ok(!updates.some(update => update.panel === 'saved'));
});

test('an incomplete account response cannot start loading saved Guest activity', async t => {
  setup(t);
  const paths = [], panels = [];
  globalThis.fetch = async path => { paths.push(path); return response({ account: { id: 'unverified' } }); };
  await loadCustomerDashboard(new AbortController().signal, panel => panels.push(panel));
  assert.deepEqual(paths, ['/api/account']);
  assert.deepEqual(panels, ['accountError']);
});

for (const failure of ['timeout', 'unavailable', 'network']) {
  test(`an account ${failure} preserves the session for retry without loading Guest activity`, async (t) => {
    setup(t);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const updates = [];
    const sessionBefore = window.localStorage.getItem(DASHBOARD_SESSION_KEY);
    globalThis.fetch = async (path, { signal }) => {
      if (path === '/api/account') {
        if (failure === 'network') throw new TypeError('Failed to fetch');
        if (failure === 'unavailable') return new Response(JSON.stringify({ ok: false }), { status: 503 });
        return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
      }
      assert.fail('No private panels should load before account verification');
    };
    const loading = loadCustomerDashboard(new AbortController().signal, (panel, data) => updates.push({ panel, data }));
    if (failure === 'timeout') t.mock.timers.tick(15000);
    await loading;
    assert.ok(updates.some(update => update.panel === 'accountError'));
    assert.deepEqual(updates.map(update => update.panel), ['accountError']);
    assert.equal(window.localStorage.getItem(DASHBOARD_SESSION_KEY), sessionBefore);
  });
}

for (const status of [401, 403, 404]) {
  test(`an account ${status} stops loading private customer panels`, async (t) => {
    setup(t);
    const paths = [], updates = [];
    globalThis.fetch = async (path) => {
      paths.push(path);
      return new Response(JSON.stringify({ ok: false, error: 'Account unavailable.' }), { status });
    };
    await assert.rejects(loadCustomerDashboard(new AbortController().signal, (panel) => updates.push(panel)), error => error.status === (status === 404 ? 401 : status));
    assert.deepEqual(paths, ['/api/account']);
    assert.deepEqual(updates, []);
  });
}

test('closing the dashboard during account loading does not publish a failure or request more panels', async (t) => {
  setup(t);
  const controller = new AbortController(), updates = [], paths = [];
  globalThis.fetch = async (path, { signal }) => {
    paths.push(path);
    return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  };
  const loading = loadCustomerDashboard(controller.signal, (panel) => updates.push(panel));
  controller.abort();
  await assert.rejects(loading, { name: 'AbortError' });
  assert.deepEqual(updates, []);
  assert.deepEqual(paths, ['/api/account']);
});
