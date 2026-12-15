import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const id = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const code = ts.transpileModule(readFileSync('app/internal/InternalFullProfile.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture() {
  const refs = [], messages = [], timers = new Set(), exports = {};
  const child = { postMessage: message => messages.push(message) };
  let index = 0, effects = [], cleanups = [], receive;
  const context = {
    exports,
    window: {
      location: { origin: 'https://example.invalid' },
      setTimeout: callback => { timers.add(callback); return callback; }, clearTimeout: callback => timers.delete(callback),
      addEventListener: (_name, handler) => { receive = handler; }, removeEventListener() {},
    },
    require: name => name === 'react' ? {
      useRef: initial => { const slot = index++; return refs[slot] ||= { current: slot === 0 ? { contentWindow: child } : initial }; },
      useCallback: callback => callback, useEffect: effect => effects.push(effect),
    } : name === 'react/jsx-runtime' ? require(name) : {},
  };
  vm.runInNewContext(code, context);
  return {
    messages, timers,
    render(props) {
      cleanups.forEach(cleanup => cleanup?.()); effects = []; index = 0;
      const tree = exports.InternalFullProfile(props);
      cleanups = effects.map(effect => effect());
      return tree;
    },
    send(data, overrides = {}) { receive({ origin: context.window.location.origin, source: child, data, ...overrides }); },
  };
}

test('an idle viewer warms without a timeout and keeps the same frame URL when a profile opens', () => {
  const f = fixture();
  const props = { profile: null, onClose: () => assert.fail('An idle viewer cannot close a profile') };
  const idle = f.render(props);
  assert.equal(f.timers.size, 0);
  f.send({ type: 'mydancr:internal-profile-ready' });
  assert.equal(f.messages.at(-1).type, 'mydancr:internal-profile-clear');
  const loading = f.render({ ...props, profileId: id });
  assert.equal(loading.props.src, idle.props.src);
  assert.equal(f.timers.size, 1);
  const open = f.render({ ...props, profile: { id }, profileId: id });
  assert.equal(open.props.src, idle.props.src);
  assert.equal(f.messages.at(-1).type, 'mydancr:internal-profile-open');
  assert.equal(f.messages.at(-1).profile.id, id);
});

test('ready, error and close events from old profiles or other frames cannot affect the active profile', () => {
  const f = fixture();
  const calls = [];
  f.render({ profile: { id }, onReady: () => calls.push('ready'), onError: () => calls.push('error'), onClose: () => calls.push('close') });
  for (const type of ['shown', 'error', 'close']) {
    const data = { type: `mydancr:internal-profile-${type}`, profileId: id };
    f.send({ ...data, profileId: otherId });
    f.send(data, { source: {} });
    f.send(data, { origin: 'https://foreign.invalid' });
  }
  assert.deepEqual(calls, []);
  f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
  assert.deepEqual(calls, ['ready']);
  assert.equal(f.timers.size, 0);
  f.send({ type: 'mydancr:internal-profile-close', profileId: id });
  assert.deepEqual(calls, ['ready', 'close']);
  f.render({ profile: null, onClose: () => assert.fail('A stale close cannot reopen or dismiss anything') });
  f.send({ type: 'mydancr:internal-profile-close', profileId: id });
  assert.equal(f.messages.at(-1).type, 'mydancr:internal-profile-clear');
});

for (const publicSlug of [undefined, 'star']) test(`${publicSlug ? 'public' : 'staff'} card acknowledgements require the same viewer and dancer, and cannot signal authorization`, () => {
  const f = fixture(), calls = [];
  const dashboardCard = { stageName: 'Aria', city: 'Las Vegas' };
  const props = { profile: null, profileId: id, publicSlug, dashboardCard, initialPhotoUrl: 'https://example.invalid/card',
    onReady: () => calls.push('ready'), onClose() {} };
  f.render(props);
  const message = f.messages.at(-1);
  assert.equal(message.type, publicSlug ? 'mydancr:public-profile-open' : 'mydancr:dashboard-profile-card');
  assert.deepEqual(message.dashboardCard || message.card, dashboardCard);
  assert.equal(message.initialPhotoUrl, props.initialPhotoUrl);
  const paint = { type: 'mydancr:dashboard-profile-card', profileId: id };
  f.send({ ...paint, profileId: otherId });
  f.send(paint, { origin: 'https://foreign.invalid' });
  f.send(paint, { source: {} });
  assert.deepEqual(calls, []);
  f.send(paint);
  assert.deepEqual(calls, [], 'the old card signal must not reveal a partial profile');
  assert.equal(f.timers.size, 1);
  if (!publicSlug) {
    f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
    assert.deepEqual(calls, []);
    f.render({ ...props, profile: { id, summaryOnly: true } });
    f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
    assert.deepEqual(calls, [], 'a roster summary is not the full profile');
    f.render({ ...props, profile: { id } });
    assert.equal(f.messages.at(-1).type, 'mydancr:internal-profile-open');
  }
  f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
  assert.deepEqual(calls, ['ready']);
});

test('customer profiles reuse the same frame with a public request and matching readiness', () => {
  const f = fixture(), calls = [];
  const idle = f.render({ profile: null, onClose() {} });
  const opened = f.render({ profile: null, profileId: id, publicSlug: 'star', hidden: true,
    onReady: () => calls.push('ready'), onClose() {} });
  assert.equal(opened.props.src, idle.props.src);
  assert.equal(opened.props.style.visibility, 'hidden');
  assert.deepEqual(JSON.parse(JSON.stringify(f.messages.at(-1))), { type: 'mydancr:public-profile-open', profileId: id, slug: 'star' });
  f.send({ type: 'mydancr:internal-profile-shown', profileId: otherId });
  assert.deepEqual(calls, []);
  f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
  assert.deepEqual(calls, ['ready']);
  assert.equal(f.timers.size, 0);
});

test('VIP request cards without a public slug wait for the selected venue profile', () => {
  const f = fixture(), shown = [];
  f.render({ profile: null, profileId: id, vipVenueId: otherId, onReady: () => shown.push(id), onClose() {} });
  assert.deepEqual(JSON.parse(JSON.stringify(f.messages.at(-1))), { type: 'mydancr:public-profile-open', profileId: id, vipVenueId: otherId });
  f.send({ type: 'mydancr:internal-profile-shown', profileId: otherId });
  assert.deepEqual(shown, []);
  f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
  assert.deepEqual(shown, [id]);
});

test('VIP request state never sends another profile open, but a new frame still gets the current selection', () => {
  const f = fixture();
  const props = { profile: null, profileId: id, publicSlug: 'aria', vipVenueId: otherId, onClose() {},
    vipRequest: { added: false, disabled: false, message: '' } };
  f.render(props);
  f.render({ ...props, vipRequest: { ...props.vipRequest } });
  const updated = { ...props, vipRequest: { ...props.vipRequest, added: true } };
  f.render(updated);
  assert.deepEqual(f.messages.map(message => message.type), ['mydancr:public-profile-open', 'mydancr:vip-profile-state']);
  assert.deepEqual({ ...f.messages.at(-1) }, { type: 'mydancr:vip-profile-state', profileId: id, vipVenueId: otherId, vipRequest: updated.vipRequest });
  f.send({ type: 'mydancr:internal-profile-ready' });
  assert.equal(f.messages.at(-1).type, 'mydancr:public-profile-open');
  assert.equal(f.messages.at(-1).vipRequest.added, true);
  f.render({ ...props, profileId: '' });
  f.render(props);
  assert.equal(f.messages.at(-1).type, 'mydancr:public-profile-open');
});

test('VIP queue actions accept only the active trusted frame and never close the profile', () => {
  const f = fixture(), calls = [];
  const props = { profile: null, profileId: id, publicSlug: 'aria',
    vipRequest: { added: false, disabled: false, message: '' }, onVipRequest: () => calls.push('add'),
    onClose: () => assert.fail('Request must leave the full profile open') };
  f.render(props);
  const data = { type: 'mydancr:vip-profile-request', profileId: id, selected: true };
  f.send({ ...data, profileId: otherId }); f.send(data, { source: {} }); f.send(data, { origin: 'https://foreign.invalid' });
  assert.deepEqual(calls, []);
  f.send(data); assert.deepEqual(calls, ['add']);
  for (const vipRequest of [undefined, { added: true, disabled: false }, { added: false, disabled: true }]) {
    f.render({ ...props, vipRequest }); f.send(data);
  }
  assert.deepEqual(calls, ['add']);
  f.render({ ...props, publicSlug: undefined }); f.send(data);
  assert.deepEqual(calls, ['add'], 'internal table profiles cannot send VIP selections');
  f.render({ ...props, profileId: '' }); f.send(data);
  assert.deepEqual(calls, ['add']);
  const remove = { ...data, selected: false };
  f.render({ ...props, onVipRequest: () => calls.push('remove'), vipRequest: { added: true, disabled: false } });
  f.send(data); // Stale add from the old button state.
  f.send(remove);
  f.render(props); f.send(remove);
  assert.deepEqual(calls, ['add', 'remove']);
});

test('public presses use the public read even if the viewer becomes ready after the press', () => {
  const f = fixture();
  f.render({ profile: null, prefetchProfile: { id, slug: 'aria' }, onClose() {} });
  f.send({ type: 'mydancr:internal-profile-ready' });
  assert.equal(f.messages.at(-1).type, 'mydancr:public-profile-prefetch');
  assert.equal(f.messages.at(-1).profileId, id);
  assert.equal(f.messages.at(-1).slug, 'aria');
  assert.equal(f.messages.at(-1).vipVenueId, undefined);
  f.render({ profile: null, onClose() {} });
  assert.ok(f.messages.some(message => message.type === 'mydancr:public-profile-cancel'));
});

test('VIP warmup retries when the frame is ready and carries the loaded grid image on open', () => {
  const f = fixture();
  const intent = { id, venueId: otherId, previewPhotoIds: ['photo'] };
  f.render({ profile: null, prefetchProfile: intent, onClose() {} });
  f.send({ type: 'mydancr:internal-profile-ready' });
  assert.equal(f.messages.at(-1).type, 'mydancr:vip-profile-prefetch');
  assert.equal(f.messages.at(-1).profileId, id);
  assert.equal(f.messages.at(-1).vipVenueId, otherId);
  assert.deepEqual(f.messages.at(-1).previewPhotoIds, intent.previewPhotoIds);
  const initialPhotoUrl = 'blob:https://example.invalid/roster-photo';
  const vipCard = { stageName: 'Aria', venueName: 'Club', workingNow: true };
  let shown = 0;
  f.render({ profile: null, profileId: id, publicSlug: 'aria', vipVenueId: otherId, prefetchProfile: intent, initialPhotoUrl,
    vipCard, onReady() { shown++; }, onClose() {} });
  assert.equal(f.messages.at(-1).type, 'mydancr:public-profile-open');
  assert.equal(f.messages.at(-1).initialPhotoUrl, initialPhotoUrl);
  assert.deepEqual(f.messages.at(-1).previewPhotoIds, intent.previewPhotoIds);
  assert.deepEqual(f.messages.at(-1).vipCard, vipCard);
  const signal = { type: 'mydancr:vip-profile-card', profileId: id, vipVenueId: otherId };
  f.send({ ...signal, profileId: otherId });
  f.send({ ...signal, vipVenueId: id });
  f.send(signal, { source: {} });
  f.send(signal, { origin: 'https://other.invalid' });
  assert.equal(shown, 0);
  f.send(signal);
  assert.equal(shown, 0);
  assert.equal(f.timers.size, 1, 'the authorized read still has its timeout');
  f.send({ type: 'mydancr:internal-profile-shown', profileId: id });
  assert.equal(shown, 1);
  assert.equal(f.timers.size, 0);
});
