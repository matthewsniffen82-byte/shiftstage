import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as deviceDeals from '../src/lib/dancr/customer-device-deals.ts';

const require = createRequire(import.meta.url);
const files = ['DashboardClient', 'DashboardShared', 'CustomerDashboardPanels', 'CustomerProfileViewer', 'VenueDashboardPanels', 'VenueDashboardDemoSwitch', 'DancerDashboardPanels', 'DancerProfileEditor', 'DancerAvatarPanel', 'DancerPhotoPanel', 'DancerShiftManager', 'DashboardStyles'];
const source = name => readFileSync(new URL('../app/dashboard/' + name + '.tsx', import.meta.url), 'utf8');

test('dashboard role boundaries stay small and shared controls cannot import role panels', () => {
  const root = source('DashboardClient');
  assert.ok(root.split('\n').length < 900);
  for (const role of ['Dancer', 'Venue']) {
    assert.match(root, new RegExp('dynamic\\(\\(\\) => import\\("\\./' + role + 'DashboardPanels"\\)'));
    assert.doesNotMatch(root, new RegExp('from "\\./' + role + 'DashboardPanels"'));
  }
  for (const file of files) assert.ok(source(file).split('\n').length < 1800, file);
  assert.doesNotMatch(source('DashboardShared'), /from "\.\/(?:Dancer|Venue|Customer)(?:DashboardPanels|ProfileEditor|PhotoPanel|AvatarPanel)"/);
  assert.doesNotMatch(source('DancerProfileEditor'), /from "\.\/DancerDashboardPanels"/);
});

// Load actual module imports, including resolved dynamic components. This catches
// missing exports/cycles that the compatibility source view cannot exercise.
async function renderDashboard(role, initialState = {}, loading = true) {
  const cache = new Map();
  const pending = [];
  let stateIndex = 0;
  function load(name) {
    if (cache.has(name)) return cache.get(name);
    const exports = {};
    cache.set(name, exports);
    const code = ts.transpileModule(source(name), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
    vm.runInNewContext(code, { exports, require: path => {
      if (path === 'react') return { ...React, useState: value => {
        const index = stateIndex++;
        return React.useState(index === 0 ? initialState : index === 1 ? loading : value);
      } };
      if (path === 'react/jsx-runtime') return require(path);
      if (path === 'next/link') return { default: ({ children, href }) => React.createElement('a', { href }, children) };
      if (path === 'next/dynamic') return { default: loader => {
        let component = () => null;
        pending.push(loader().then(result => { component = result.default || result; }));
        return props => React.createElement(component, props);
      } };
      if (path.endsWith('/customer-device-deals')) return deviceDeals;
      if (path === '../components/dashboard-help-scope') return { DashboardHelpProvider: ({ children }) => children, DashboardHelpArea: ({ children }) => children, useDashboardHelpArea() {} };
      if (path.endsWith('/payout-copy')) return require('../src/lib/dancr/payout-copy.ts');
      if (path.endsWith('/profile-approval')) return require('../src/lib/dancr/profile-approval.ts');
      if (path.endsWith('/dancer-check-in-state')) return require('../src/lib/dancr/dancer-check-in-state.ts');
      if (path.endsWith('/dancer-submission-media')) return require('../src/lib/dancr/dancer-submission-media.ts');
      if (path.endsWith('/media-limits')) return require('../src/lib/dancr/media-limits.ts');
      if (path.endsWith('/venue-dashboard-demo')) return require('../src/lib/dancr/venue-dashboard-demo.ts');
      if (path.endsWith('/customer-night')) return require('../src/lib/dancr/customer-night.ts');
      if (path === './useVenueOperations') return { useVenueOperations: () => ({ operations: null, error: '' }) };
      if (path === './useVenueAnalytics') return { useVenueAnalytics: () => ({ analytics: undefined, status: '' }) };
      if (path === '../internal/InternalRoster') return { VenueProfileProvider: ({ children }) => children };
      if (path.endsWith('/club-deal-presets')) return require('../src/lib/dancr/club-deal-presets.ts');
      if (path === './customer-dashboard-view') return require('../app/dashboard/customer-dashboard-view.ts');
      if (path === './avatar-upload-state') return require('../app/dashboard/avatar-upload-state.ts');
      if (path === './dancer-avatar-preview') return require('../app/dashboard/dancer-avatar-preview.ts');
      if (path === './useDancerClubMedia') return { useDancerClubMedia: () => ({ statuses: [], clubs: [], loading: false, error: '' }) };
      if (path === './useDancerMediaClubSelection') return { useDancerMediaClubSelection: state => ({ ...state, selection: '', selectedClub: null, onSelectClub() {} }) };
      if (path === './useDancerProfileVideos') return { useDancerProfileVideos: () => ({ uploadedVideos: [], isMediaLoading: false, mediaError: '', setUploadedVideos() {} }) };
      if (files.includes(path.slice(2))) return load(path.slice(2));
      return new Proxy(() => null, { get: (_target, key) => key === 'then' ? undefined : key === '__esModule' ? false : () => null });
    } });
    return exports;
  }
  const root = load('DashboardClient');
  while (pending.length) await Promise.all(pending.splice(0));
  return renderToStaticMarkup(React.createElement(root.default, { role })).replace(/<style>[\s\S]*?<\/style>/g, '');
}
test('customer dashboard stays hidden until the account is verified', async () => {
  const html = await renderDashboard('customer');
  assert.match(html, /Checking your account/);
  assert.doesNotMatch(html, /Guest|My Night|Saved|Alerts|customer-dashboard-grid/);
});
test('session recovery still hides protected content through the new module graph', async () => {
  const html = await renderDashboard('customer', { error: 'Sign in again', signInRequired: true }, false);
  assert.match(html, /<button[^>]*data-sign-in-action[^>]*>Sign in<\/button>/);
  assert.doesNotMatch(html, /Followed Dancers/);
});

for (const scenario of ['active', 'cancelled', 'empty']) test('guest dashboard prioritizes only active plans: ' + scenario, async () => {
  const goingSignals = scenario === 'empty' ? [] : [{
    shiftId: 'test-shift',
    shift: {
      id: 'test-shift', status: scenario === 'cancelled' ? 'cancelled' : 'posted',
      startsAt: new Date(Date.now() - 60_000).toISOString(),
      endsAt: new Date(Date.now() + 3_600_000).toISOString(),
      dancer: { id: 'test-dancer', stageName: 'Sample dancer' },
      venue: { id: 'test-club', name: 'Sample club' },
    },
  }];
  const html = await renderDashboard('customer', {
    account: { id: 'guest-1', role: 'customer', displayName: 'Sample guest' },
    saved: { follows: [], venueFollows: [], dealSaves: [], goingSignals },
  }, false);
  assert.match(html, /id="customer-view-night"[^>]*aria-label="My Night"/);
  assert.equal((html.match(/id="customer-going"/g) || []).length, scenario === 'active' ? 1 : 0);
  const night = html.slice(html.indexOf('id="customer-view-night"'), html.indexOf('id="customer-view-saved"'));
  assert.equal(night.includes('Sample dancer'), scenario === 'active');
  assert.equal(night.includes('id="customer-plans-list"'), scenario === 'active');

});
for (const role of ['dancer', 'venue']) test(role + ' panels render after their dynamic modules resolve', async () => {
  const html = await renderDashboard(role, { account: { role, displayName: 'Module test' }, profile: { stageName: 'Module test', city: 'Las Vegas' } }, false);
  if (role === 'dancer') {
    assert.match(html, /id="dancer-onboarding-heading"[^>]*>Build your profile<\/h2>/);
    assert.match(html, /role="progressbar" aria-label="Dancer signup"[^>]*aria-valuenow="2"/);
    assert.doesNotMatch(html, /id="dancer-onboarding-nfc"/);
  } else {
    assert.ok(html.includes('Club Deals'));
  }
  assert.ok(html.includes(role + '-dashboard'));
  assert.doesNotMatch(html, /Loading your dashboard/);
});
