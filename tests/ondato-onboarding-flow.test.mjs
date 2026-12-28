import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { dancerSubmissionMedia } from "../src/lib/dancr/dancer-submission-media.ts";
import React from 'react';
import { dancerSetupHelpContext } from '../src/lib/dancr/dashboard-help-context.ts';
import { renderToStaticMarkup } from 'react-dom/server';
import { MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS } from '../src/lib/dancr/media-limits.ts';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../app/dashboard/DancerProfileEditor.tsx', import.meta.url), 'utf8');
const component = source.slice(source.indexOf('export function DancerOnboardingCommand('), source.indexOf('function persistedStageNameAndCity('));
const code = ts.transpileModule(component, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
function render(effectiveStatus, verification, profileOverrides = {}, submitted = true) {
  const exports = {}; let stateIndex = 0;
  const states = [];
  vm.runInNewContext(code, {
    exports, require, useState: initial => {
      const index = stateIndex++;
      if (!(index in states)) states[index] = initial;
      return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    }, useRef: value => ({ current: value }),
    useMemo: fn => fn(), useCallback: fn => fn, useEffect() {},
    dancerSetupHelpContext, useDashboardHelpArea() {}, DashboardHelpArea: ({children}) => children, SamsungBrandFill: () => null,
    persistedDancerStageName: profile => profile.stageName,
    MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS, dancerSubmissionMedia,
    DancerAgeVerificationGate: ({ profileSubmitted, onVerificationChange }) => {
      if (verification) onVerificationChange(verification);
      return React.createElement('div', { 'data-profile-submitted': profileSubmitted });
    },
    DancerProfileAgreementReview: ({ children }) => React.createElement('div', null, 'PROFILE_AGREEMENT_REVIEW', children),
  });
  const draw = () => renderToStaticMarkup(exports.DancerOnboardingCommand({
    accountContent: React.createElement('details', null, React.createElement('summary', null, 'Account settings')),
    effectiveStatus, profile: { id: 'synthetic', stageName: 'Synthetic dancer', city: 'Las Vegas', avatarPhotoUrl: '/synthetic', onboarding_video_count: 1, dancer_photos: [1,2,3].map(id=>({id,review_status:'approved',is_primary:id===1})), ...profileOverrides },
    profileMediaContent: ({onMediaSubmissionChange}) => {
      onMediaSubmissionChange(submitted, submitted === true);
      return React.createElement('div', null, 'PROFILE_SETUP_TOOLS');
    },
    venueVerificationContent: React.createElement('div', null, 'FIRST_TAP_TOOLS'),
  }));
  // Re-render after receiving the media receipt, then the verification result.
  draw(); stateIndex = 0;
  draw(); stateIndex = 0;
  return draw();
}

test('dancer progress marks each completed step through verification', () => {
  const states = html => {
    const track = html.match(/<div class="flow-progress-track"[^>]*>(.*?)<\/div>/)[1];
    return Array.from(track.matchAll(/<span class="([^"]*)"/g), match => match[1]);
  };
  assert.deepEqual(states(render('draft', null)), ['is-complete', 'is-current', '']);
  assert.deepEqual(states(render('pending_review', { status: 'not_started' })), ['is-complete', 'is-complete', 'is-current']);
  assert.deepEqual(states(render('pending_review', { status: 'verified' })), Array(3).fill('is-complete'));
});

test('a draft opens the combined profile with no age or club controls', () => {
  const html = render('draft', { status: 'verified' });
  assert.match(html, /Build your profile/);
  assert.match(html, /aria-valuenow="2"/);
  assert.match(html, /aria-valuetext="Step 2 of 3 · Build your profile"/);
  assert.match(html, /PROFILE_SETUP_TOOLS.*PROFILE_AGREEMENT_REVIEW/);
  assert.doesNotMatch(html, /FIRST_TAP_TOOLS|data-profile-submitted|Edit profile/);
});

test('a stale verified result cannot bypass an incomplete profile, required photo or video', () => {
  for (const changes of [
    { stageName: '' }, { city: '' }, { onboarding_video_count: 0 },
    { dancer_photos: [1,2,3].map(id => ({ id, review_status: 'approved', is_primary: false })) },
    { dancer_photos: [1,2,3].map(id => ({ id, review_status: id === 3 ? 'rejected' : 'approved', is_primary: id === 1 })) },
  ]) {
    const html = render('pending_review', { status: 'verified' }, changes);
    assert.match(html, /Build your profile/);
    assert.doesNotMatch(html, /FIRST_TAP_TOOLS|data-profile-submitted/);
  }
});

test('account settings stay out of the profile check and return when it resolves', () => {
  const checking = render('pending_review', null, {}, null);
  assert.match(checking, /Checking your profile…/);
  assert.doesNotMatch(checking, /Account settings/);
  assert.match(render('pending_review', null, {}, false), /Build your profile[\s\S]*Account settings/);
  assert.match(render('pending_review', { status: 'verified' }), /FIRST_TAP_TOOLS[\s\S]*Account settings/);
});

test('on return, only a confirmed media receipt can open verification', () => {
  for (const submitted of [null, false]) {
    const html = render('pending_review', { status: 'verified' }, {}, submitted);
    assert.match(html, submitted === null ? /Checking your profile/ : /Build your profile/);
    assert.doesNotMatch(html, /FIRST_TAP_TOOLS|data-profile-submitted/);
  }
});

test('first-tap tools wait for a verified result, even with a legacy optional response', () => {
  for (const required of [true, false]) {
    for (const status of [null, 'not_started', 'pending', 'review', 'failed', 'rejected', 'expired']) {
      const html = render('pending_review', status && { status, required });
      assert.match(html, /Verify your identity/);
      assert.match(html, /aria-valuetext="Step 3 of 3 · Verify your identity"/);
      assert.match(html, /aria-valuenow="3"/);
      assert.match(html, /data-profile-submitted="true"/);
      assert.doesNotMatch(html, /FIRST_TAP_TOOLS|Profile setup complete/);
    }
    const verified = render('pending_review', { status: 'verified', required });
    assert.match(verified, /Profile setup complete/);
    assert.match(verified, /FIRST_TAP_TOOLS/);
    assert.doesNotMatch(verified, /Working now|profile is live|PROFILE_AGREEMENT_REVIEW/i);
  }
});

test('submitted uploads allow verification before approval and only verified adults can tap', () => {
  const profile = { onboarding_video_count: 1, avatarPhotoUrl: '', dancer_photos: [], pending_photo_reviews: [1,2,3].map(id=>({id,decision:'review',status:'moderating',upload_context:id===1?'profile_main':'profile_gallery:'+id})) };
  assert.deepEqual(dancerSubmissionMedia(profile), {count:3,hasMain:true,videoCount:1});
  const waiting = render('pending_review', {required:true,status:'not_started'}, profile);
  assert.match(waiting, /data-profile-submitted="true"/);
  assert.doesNotMatch(waiting, /FIRST_TAP_TOOLS/);
  const verified = render('pending_review', {required:true,status:'verified'}, profile);
  assert.match(verified, /FIRST_TAP_TOOLS/);
});
