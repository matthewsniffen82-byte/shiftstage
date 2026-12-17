import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ondatoHostedUrl } from '../src/lib/dancr/ondato-url.ts';
import * as biometricConsent from '../src/lib/dancr/biometric-consent-version.ts';
const require = createRequire(import.meta.url);
const code = ts.transpileModule(readFileSync(new URL('../app/dashboard/DancerAgeVerificationGate.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function render(verification, props = {}) {
  const exports = {}; let state = 0;
  vm.runInNewContext(code, { exports, require(name) {
    if (name === 'react/jsx-runtime') return require(name);
    if (name === 'react') return { ...React, useState: initial => [state++ === 0 ? verification : initial, () => {}], useEffect() {}, useCallback: fn => fn, useRef: value => ({ current: value }) };
    if (name === './dashboard-session') return { requestDashboardJson() { throw new Error('No network while rendering'); } };
    if (name === '@/src/lib/dancr/ondato-url') return { ondatoHostedUrl };
    if (name === '@/src/lib/dancr/biometric-consent-version') return biometricConsent;
    if (name === '../components/dashboard-help-scope') return { useDashboardHelpArea() {} };
    throw new Error(name);
  } });
  return renderToStaticMarkup(exports.default({ children: React.createElement('div', null, 'PRIVATE_DANCER_TOOLS'), ...props }));
}
test('unknown status shows loading without suggesting the dancer needs another age check', () => {
  const html = render(null, { loadingLabel: 'Loading results…' });
  assert.match(html, /role="status">Loading results…/);
  assert.match(html, /aria-busy="true"/);
  assert.doesNotMatch(html, /PRIVATE_DANCER_TOOLS|Verify you’re 18\+|Check verification status|<button|Ondato/);
});

test('pending and unconfigured required checks do not render dancer tools', () => {
  for (const verification of [...['not_started', 'pending', 'in_review', 'declined'].map(status => ({ required: true, configured: true, status })), { required: true, configured: false, status: 'not_started' }]) {
    const html = render(verification); assert.ok(!html.includes('PRIVATE_DANCER_TOOLS')); assert.ok(html.includes('Verify you’re 18+'));
  }
});
test('the guided identity step retains the age requirement without a duplicate heading', () => {
  const html = render({ required: true, configured: true, status: 'not_started' }, { profileSubmitted: true, helpContext: 'setup-age' });
  assert.match(html, /aria-labelledby="dancer-onboarding-heading"/);
  assert.match(html, /You must be 18 or older\. Have your photo ID ready\./);
  assert.doesNotMatch(html, /<h2/);
});

test('setup and standalone verification show only the action for the current status', () => {
  for (const helpContext of ['setup-age', 'dancer-verification']) {
    for (const [status, action] of [
      ['not_started', 'Verify my age'], ['expired', 'Verify my age'], ['declined', 'Verify my age'],
      ['pending', 'Continue verification'], ['in_review', 'Check verification status'],
    ]) {
      const html = render({ required: true, configured: true, status }, { helpContext });
      assert.deepEqual([...html.matchAll(/<button\b[^>]*>([^<]*)<\/button>/g)].map(match => match[1]), [action], status);
    }
    const unavailable = render({ required: true, configured: false, status: 'not_started' }, { helpContext });
    assert.doesNotMatch(unavailable, /dancer-age-actions|<button/);
  }
});

test('only verified adults retain access', () => {
  assert.ok(render({ required:true, configured:true, status:'verified' }).includes('PRIVATE_DANCER_TOOLS'));
  assert.ok(!render({ required:false, configured:false, status:'not_started' }).includes('PRIVATE_DANCER_TOOLS'));
});
test('verification starts only after acknowledgement and in-review sessions do not offer another paid attempt', () => {
  const html = render({ required: true, configured: true, status: 'not_started' });
  assert.match(html, /type="checkbox"/); assert.match(html, /class="button primary" disabled=""/);
  assert.match(html, /Ondato will ask for ID photos and a live selfie/); assert.ok(!html.includes('Didit'));
  const review = render({ required: true, configured: true, status: 'in_review' });
  assert.ok(!review.includes('button primary')); assert.ok(review.includes('Check verification status'));
});

test('age verification starts after profile submission and before the club tap', () => {
  const state = { required: true, configured: true, status: 'not_started' };
  const before = render(state, { profileSubmitted: false });
  assert.match(before, /Finish and submit your dancer profile first/);
  assert.doesNotMatch(before, /dancer-age-actions|<button/);
  const after = render(state, { profileSubmitted: true });
  assert.match(after, /before your first club tap/);
  assert.ok(after.includes('button primary'));
});
