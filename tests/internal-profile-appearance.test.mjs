import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import postcss from 'postcss';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const embedCss = postcss.parse(readFileSync('src/live-shell/styles/internal-profile-embed.css', 'utf8'));

test('only club staff lose the photo and video Like and Share controls', () => {
  const rule = embedCss.nodes.find(node => node.selector?.includes('[data-internal-profile-audience="staff"]')
    && node.selector.includes('.profile-photo-viewer-like'));
  assert.ok(rule.selector.includes(':is(#profilePhotoViewer, #profileTvViewer)'));
  assert.ok(rule.selector.endsWith(':is(.profile-photo-viewer-like, .profile-photo-viewer-share, .profile-tv-viewer-like, .profile-tv-viewer-share)'));
  assert.ok(rule.nodes.some(node => node.prop === 'display' && node.value === 'none' && node.important));
});

test('Android Request uses the club accent and contrasting text even without a photo dimming signal', () => {
  const filters = new Map();
  embedCss.walkDecls('filter', decl => {
    const selectors = [];
    let media;
    for (let node = decl.parent; node; node = node.parent) {
      if (node.type === 'rule') selectors.unshift(node.selector);
      if (node.name === 'media') media = node.params;
    }
    const scope = selectors.join(' ');
    if (!scope.includes('data-internal-table-request')) return;
    assert.match(media, /forced-colors: none/);
    assert.match(scope, /html\.internal-profile-embed:is\(\.is-android, \.is-samsung-browser\)/);
    assert.doesNotMatch(scope, /data-android-dimmed/);
    assert.match(scope, /:enabled:not\(\[data-request-sent\], \[aria-busy="true"\]\)/);
    filters.set(decl.value, scope);
  });
  assert.match(filters.get('url("#internal-profile-brand")'), /::before$/);
  assert.match(filters.get('var(--internal-request-ink, none)'), /> span$/);
});

test('staff and customer profiles inherit the normal full-profile surfaces and frame', () => {
  let overrides = 0;
  embedCss.walkRules(rule => {
    const skin = /::before$|::after$| > \.profile-featured-column$|\.profile-options-panel$| #profileBackdrop$| body(?:\[[^\]]+\])?$/.test(rule.selector);
    if (!skin || rule.selector.includes('data-venue-guest-color') || rule.selector.includes('data-internal-table-request') || rule.selector.includes('internal-request-sent-label')) return;
    if (!rule.nodes.some(node => ['background', 'box-shadow', 'border-left-color'].includes(node.prop))) return;
    for (const selector of rule.selectors) assert.ok(selector.includes('[data-internal-profile-audience="guest"]'), selector);
    overrides++;
  });
  assert.equal(overrides, 6, 'all internal surface/frame/menu overrides apply only to table guests');
});

const code = ts.transpileModule(readFileSync('app/internal/FullProfileDialog.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture() {
  const states = [], exports = {}, events = [];
  const dialog = { open: false, querySelector: selector => selector === 'iframe' ? { focus: () => events.push('focus') } : null, showModal() { this.open = true; events.push('show'); }, close() { this.open = false; events.push('close'); } };
  const listeners = new Map(), depsByIndex = [], cleanups = [];
  let index = 0, effectIndex, effects, changed;
  vm.runInNewContext(code, {
    exports, document: {
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: (name, callback) => { if (listeners.get(name) === callback) listeners.delete(name); },
    },
    require: name => name === 'react' ? {
      useRef: initial => {
        const i = index++;
        return states[i] ??= { current: initial === null ? dialog : initial };
      },
      useLayoutEffect(callback, deps) {
        const slot = effectIndex++;
        if (!depsByIndex[slot] || deps.some((dep, i) => dep !== depsByIndex[slot][i])) effects.push([slot, callback]);
        depsByIndex[slot] = deps;
      },
      useState: initial => {
        const i = index++;
        if (!(i in states)) states[i] = initial;
        return [states[i], value => {
          const next = typeof value === 'function' ? value(states[i]) : value;
          if (next !== states[i]) { states[i] = next; changed = true; }
        }];
      },
    } : name === 'react/jsx-runtime' ? require(name)
      : name === '@/public/profile-action-feedback' ? { default: require('../public/profile-action-feedback.js') }
        : { InternalFullProfile: 'iframe' },
  });
  return { dialog, events, listeners, render(props) {
    let tree, renders = 0;
    do {
      index = 0; effectIndex = 0; changed = false; effects = [];
      tree = exports.ClubProfileDialog(props);
      for (const [slot] of effects) cleanups[slot]?.();
      for (const [slot, callback] of effects) cleanups[slot] = callback();
      assert.ok(++renders < 10, 'dialog settles without a render loop');
    } while (changed);
    return tree;
  } };
}

function viewer(tree) { return tree.props.children[1]; }
function opening(tree) { return tree.props.children[0]; }

test('admin profile overlays animate from the selected row and finish one dismissal', () => {
  const source = readFileSync('app/admin/AdminClient.tsx', 'utf8');
  const hook = source.slice(source.indexOf('function useAdminProfileMotion('), source.indexOf('function ReportManager('));
  const { outputText } = ts.transpileModule(hook + '\nthis.motion = useAdminProfileMotion();', {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  const context = { useRef: current => ({ current }), useCallback: callback => callback,
    profileActionFeedback: require('../public/profile-action-feedback.js') };
  vm.runInNewContext(outputText, context);
  const runs = [];
  const node = {
    ownerDocument: { defaultView: {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 }),
    animate(frames, options) { const run = { frames, options, cancel() {} }; runs.push(run); return run; },
  };
  const motion = context.motion;
  const avatar = { getBoundingClientRect: () => ({ left: 40, top: 200, right: 92, bottom: 252, width: 52, height: 52 }) };
  motion.origin.current = { isConnected: true, closest: () => ({ querySelector: () => avatar }),
    getBoundingClientRect: () => assert.fail('the portrait takes precedence over the entire row') };
  motion.attach(node);
  assert.equal(runs[0].frames[0].scale, String(52 / 390));
  let closed = 0;
  motion.dismiss(() => closed++);
  motion.dismiss(() => closed++);
  assert.deepEqual(runs.map(run => run.options.duration), [240, 180]);
  assert.deepEqual(runs[1].frames, [runs[0].frames[1], { ...runs[0].frames[0], opacity: 0 }]);
  assert.equal(runs[1].options.fill, 'forwards');
  assert.equal(closed, 0);
  runs[1].onfinish();
  assert.equal(closed, 1);
  motion.attach(null);
});

test('closing the profile ignores late readiness and stale exit events after a switch', () => {
  const f = fixture(), runs = [], closes = [];
  Object.assign(f.dialog, {
    ownerDocument: { defaultView: {} },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 }),
    animate() { const run = { cancel() {} }; runs.push(run); return run; },
  });
  const props = id => ({ profileId: id, profile: null, onClose: () => closes.push(id),
    loadingIdentity: { id, stageName: id, sourceRect: { left: 40, top: 200, right: 300, bottom: 260, width: 260, height: 60 } } });
  const first = f.render(props('one'));
  viewer(first).props.onReady();
  f.render(props('one')).props.onCancel({ preventDefault() {} });
  viewer(first).props.onReady();
  const closing = f.render(props('one'));
  assert.equal(viewer(closing).props.hidden, false);
  assert.equal(closing.props['aria-busy'], false);
  f.render(props('two'));
  runs[1].onfinish();
  assert.deepEqual(closes, []);
  assert.equal(f.dialog.inert, false);
});

for (const audience of ['club preview', 'club dashboard', 'guest dashboard']) {
  test(`${audience} requires a confirmed profile even without an originating card`, () => {
    const f = fixture();
    const identity = { id: 'one', stageName: 'Bailey', photoUrl: 'https://example.invalid/bailey.jpg' };
    const props = { profileId: identity.id, prewarm: true, profile: null, onClose() {} };
    if (audience === 'club preview') {
      props.token = 'table-token';
      props.profile = { id: identity.id, stage_name: identity.stageName, initialPhotoUrl: identity.photoUrl, summaryOnly: true };
    } else {
      props.loadingIdentity = identity;
      if (audience !== 'club dashboard') props.publicSlug = 'bailey';
    }
    const pending = f.render(props);
    assert.equal(f.dialog.open, true);
    assert.equal(pending.props['aria-label'], 'Bailey’s full profile');
    assert.equal(opening(pending).props.className, 'ir-profile-opening');
    assert.match(JSON.stringify(opening(pending)), /Bailey/);
    assert.doesNotMatch(JSON.stringify(opening(pending)), /bailey\.jpg|profile-activity-metrics|profile-titlebar-avatar/);
    assert.equal(viewer(pending).props.hidden, true, 'previous frame content is hidden');
    viewer(pending).props.onReady();
    const full = f.render(props);
    assert.ok(!opening(full));
    assert.equal(viewer(full).props.hidden, false);
    assert.equal(viewer(full).key, viewer(pending).key);
    assert.deepEqual(f.events, ['show', 'focus']);
  });
}

for (const working of [true, false]) test(`club keeps the approved crop separate from the portrait while preparing the profile (working: ${working})`, () => {
  const f = fixture();
  const loadingIdentity = { id: 'one', stageName: 'Aria', avatarUrl: 'https://example.invalid/crop.jpg',
    avatarPosition: '0% 23%', photoUrl: 'https://example.invalid/card.jpg', workingNow: working, sourceRect: {} };
  const pending = f.render({ profileId: 'one', prewarm: true, profile: null, loadingIdentity, onClose() {} });
  const frame = viewer(pending).props;
  assert.equal(frame.hidden, true);
  assert.equal(frame.dashboardCard.workingNow, working);
  assert.equal(frame.dashboardCard.avatarUrl, loadingIdentity.avatarUrl);
  assert.equal(frame.dashboardCard.avatarPosition, '0% 23%');
  assert.equal(frame.initialPhotoUrl, loadingIdentity.photoUrl);
  assert.doesNotMatch(JSON.stringify(opening(pending)), /\.jpg|profile-titlebar-avatar/);
});

for (const audience of ['guest dashboard', 'dancer dashboard', 'admin TV', 'club dashboard', 'internal roster', 'internal table']) test(`${audience} animates once from the tapped portrait when the Home viewer is ready`, () => {
  const f = fixture();
  const runs = [];
  Object.assign(f.dialog, {
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: false }) } },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 }),
    animate(frames, options) {
      const animation = { cancel() { f.events.push('cancel'); } };
      runs.push({ frames, options, animation });
      return animation;
    },
  });
  const sourceCard = {
    isConnected: true,
    getBoundingClientRect: () => ({ left: 20, top: 200, right: 140, bottom: 400, width: 120, height: 200 }),
  };
  if (audience === 'guest dashboard') {
    const portrait = { getBoundingClientRect: sourceCard.getBoundingClientRect };
    sourceCard.querySelector = () => portrait;
    sourceCard.getBoundingClientRect = () => assert.fail('a wide row must expand from its photo');
  }
  const props = { profileId: 'one', prewarm: true, profile: null, onClose() {},
    loadingIdentity: { id: 'one', stageName: 'Demo Aria', photoUrl: 'https://example.invalid/aria.jpg', sourceCard,
      venueName: 'Example Club', city: 'Las Vegas', workingNow: true, rosterStatus: 'Affiliated',
      performanceScore: { value: 80, period: '7d', early: true } } };
  if (audience === 'club dashboard') {
    props.loadingIdentity.avatarUrl = 'https://example.invalid/aria-crop.jpg';
    props.loadingIdentity.avatarPosition = '42% 15%';
  }
  if (!audience.startsWith('internal') && audience !== 'club dashboard') props.publicSlug = 'demo-aria';
  if (audience.startsWith('internal')) {
    props.token = 'guest-token';
    props.profile = { id: 'one', stage_name: 'Demo Aria', summaryOnly: true };
    if (audience === 'internal table') props.request = { tableLabel: 'Table 1', busy: false, message: '' };
    props.onReady = () => { props.loadingIdentity = null; };
  }
  const pending = f.render(props);
  const frame = viewer(pending);
  assert.equal(frame.props.hidden, true);
  assert.equal(frame.props.initialPhotoUrl, props.loadingIdentity.photoUrl);
  assert.equal(pending.props['aria-busy'], true);
  assert.equal(f.dialog.open, true);
  assert.equal(runs.length, 0, 'the tapped screen stays in place');
  assert.doesNotMatch(JSON.stringify(opening(pending)), /profile-titlebar-avatar|profile-activity-metrics|profile-media-grid|aria\.jpg/);
  if (!props.token) {
    assert.equal(frame.props.dashboardCard.stageName, 'Demo Aria');
    assert.equal(frame.props.dashboardCard.avatarPosition, props.loadingIdentity.avatarPosition);
    assert.equal(frame.props.dashboardCard.sourceCard, undefined);
    assert.equal(frame.props.dashboardCard.sourceRect, undefined);
  }
  if (audience === 'club dashboard' || props.token) {
    props.profile = { id: 'one', stage_name: 'Demo Aria', rosterStatus: 'Affiliated', workingUntil: null, requestsTonight: 4 };
    const prepared = f.render(props);
    assert.equal(viewer(prepared).props.profile.workingUntil, null);
    assert.equal(viewer(prepared).props.hidden, true, 'wait for the media and stats handoff');
  }
  viewer(f.render(props)).props.onReady();
  const full = f.render(props);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].options.duration, 240);
  assert.equal(runs[0].options.easing, 'ease-out');
  assert.equal(runs[0].frames[0].scale, String(120 / 390));
  assert.equal(runs[0].frames[1].scale, '1');
  assert.equal(full.props['aria-busy'], false);
  assert.equal(viewer(full).props.hidden, false);
  assert.equal(f.dialog.open, true);
  assert.ok(!opening(full));
  assert.equal(viewer(full).key, viewer(pending).key);
  assert.equal(f.listeners.size, 0);
  viewer(full).props.onReady();
  f.render({ ...props, profile: { ...props.profile, id: 'one', requestsTonight: 2 }, vipRequest: { added: true } });
  assert.equal(runs.length, 1);
  let closed = 0;
  const ready = f.render({ ...props, onClose: () => closed++ });
  viewer(ready).props.onClose();
  viewer(ready).props.onClose();
  assert.equal(closed, 0, 'the viewer stays painted while shrinking');
  assert.equal(runs.length, 2);
  assert.equal(runs[1].options.duration, 180);
  assert.deepEqual(runs[1].frames, [runs[0].frames[1], { ...runs[0].frames[0], opacity: 0 }]);
  assert.equal(runs[1].options.fill, 'forwards');
  runs[1].animation.onfinish();
  assert.equal(closed, 1);
  assert.equal(f.dialog.inert, true, 'the exit stays inert until React clears the selection');
  assert.deepEqual(f.events, ['show', 'focus', 'cancel'], 'hold the exit across a delayed React commit');
  f.render({ ...props, profileId: '' });
  assert.deepEqual(f.events, ['show', 'focus', 'cancel', 'cancel', 'close']);
  assert.equal(f.dialog.inert, false);
});

for (const token of [undefined, 'guest-token']) test(`a late ${token ? 'Internal' : 'dashboard'} viewer cannot replace another dancer or take focus after cancellation`, () => {
  const f = fixture(), dismissed = [];
  const props = id => ({
    token, prewarm: true, profileId: id, profile: { id, stage_name: id }, onClose: reason => dismissed.push(reason),
    loadingIdentity: { id, stageName: id, sourceCard: {
      isConnected: true, getBoundingClientRect: () => ({}),
    } },
  });
  const first = props('first'), second = props('second');
  const old = viewer(f.render(first));
  f.render(second);
  old.props.onReady();
  const pending = f.render(second);
  assert.equal(viewer(pending).props.hidden, true);
  assert.match(JSON.stringify(token ? opening(pending) : viewer(pending).props.dashboardCard), /second/, 'no-photo card shows its name');
  pending.props.onCancel({ preventDefault() {} });
  assert.deepEqual(dismissed, ['pending']);
  const idle = { ...second, profileId: '', profile: null, loadingIdentity: null };
  f.render(idle);
  viewer(pending).props.onReady();
  assert.equal(viewer(f.render(idle)).props.hidden, true);
  assert.equal(f.listeners.size, 0);
  assert.deepEqual(f.events, ['show', 'close']);
});

test('slow VIP opens can be cancelled with Back or Escape without refreshing the dashboard', () => {
  for (const event of ['Back', 'Escape']) {
    const f = fixture();
    const cancelled = [];
    const props = { profileId: 'one', profile: null, prewarm: true, vipVenueId: 'club', onClose: reason => cancelled.push(reason) };
    const pending = f.render(props);
    if (event === 'Back') opening(pending).props.children[0].props.onClick();
    else pending.props.onCancel({ preventDefault() {} });
    assert.deepEqual(cancelled, ['pending']);
    const idle = { ...props, profileId: '', vipVenueId: undefined };
    f.render(idle);
    assert.equal(f.listeners.size, 0);
    viewer(pending).props.onReady();
    assert.equal(viewer(f.render(idle)).props.hidden, true);
    assert.deepEqual(f.events, ['show', 'close']);
  }
});

test('all roles use the Home entrance once the prepared profile becomes visible', () => {
  const animations = [];
  embedCss.walkRules(rule => {
    assert.ok(!rule.selector.includes('body[data-internal-vip-profile] #profileBackdrop.show #profileModal'));
    if (rule.selector.includes('body:not([data-internal-profile-presented]) #profileBackdrop.show #profileModal')) {
      rule.walkDecls('animation', decl => animations.push([decl.value, decl.important]));
    }
  });
  assert.deepEqual(animations, [['none', true]]);
});

for (const reduced of [false, true]) test(`VIP opens the homepage viewer once with no second profile (reduced motion: ${reduced})`, () => {
  const f = fixture(), transitions = [];
  Object.assign(f.dialog, {
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: reduced }) } },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 }),
    animate(frames, options) { const animation = { cancel() {} }; transitions.push({ frames, options, animation }); return animation; },
  });
  const props = { profileId: 'vip', vipVenueId: 'club', prewarm: true, profile: null,
    loadingIdentity: { id: 'vip', stageName: 'Aria', photoUrl: 'https://example.invalid/card.jpg',
      sourceRect: { left: 20, top: 200, right: 140, bottom: 400, width: 120, height: 200 },
      workingNow: true, venueName: 'Club', city: 'Miami' }, onClose() {} };
  const pending = f.render(props);
  assert.equal(viewer(pending).props.hidden, true);
  assert.equal(transitions.length, 0, 'no partial VIP entrance');
  assert.deepEqual({ ...viewer(pending).props.vipCard }, { stageName: 'Aria', workingNow: true, venueName: 'Club', city: 'Miami' });
  assert.equal(viewer(pending).props.initialPhotoUrl, props.loadingIdentity.photoUrl);
  viewer(pending).props.onReady();
  const first = f.render(props);
  assert.equal(f.dialog.open, true);
  assert.equal(viewer(first).props.hidden, false);
  assert.ok(!opening(first), 'only the live viewer exists during the read');
  assert.equal(first.props['aria-busy'], false);
  assert.equal(transitions.length, reduced ? 0 : 1);
  if (!reduced) {
    assert.equal(transitions[0].options.duration, 240);
    assert.equal(transitions[0].frames[0].scale, String(120 / 390));
  }
  viewer(first).props.onReady();
  const full = f.render(props);
  assert.equal(full.props['aria-busy'], false);
  assert.ok(!opening(full));
  assert.equal(viewer(full).props.hidden, false);
  assert.equal(viewer(full).key, viewer(first).key);
  assert.deepEqual(f.events, ['show', 'focus']);
  assert.equal(transitions.length, reduced ? 0 : 1, 'no second entrance after authorization');
  let closed = false;
  viewer(f.render({ ...props, onClose: () => { closed = true; } })).props.onClose();
  assert.equal(closed, reduced, 'reduced motion closes immediately');
  if (!reduced) {
    assert.equal(transitions[1].options.duration, 180);
    assert.equal(transitions[1].options.fill, 'forwards');
    assert.equal(transitions[1].frames.at(-1).opacity, 0);
    transitions[1].animation.onfinish();
    assert.equal(closed, true);
  }
  f.render({ ...props, profileId: '' });
  viewer(first).props.onReady();
  assert.equal(viewer(f.render({ ...props, profileId: '' })).props.hidden, true);
});

test('reduced motion opens the confirmed profile with no transition', () => {
  const f = fixture();
  Object.assign(f.dialog, {
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: true }) } },
    animate: () => assert.fail('reduced motion must not animate'),
  });
  const sourceCard = { isConnected: true, getBoundingClientRect: () => ({}) };
  const props = { profileId: 'one', profile: null, loadingIdentity: { id: 'one', stageName: 'One', sourceCard } };
  viewer(f.render(props)).props.onReady();
  const pending = f.render(props);
  assert.ok(!opening(pending));
  assert.equal(f.dialog.open, true);
  assert.equal(viewer(pending).props.hidden, false);
});

test('an unconfirmed photo stays offscreen with the selected name while the viewer loads', () => {
  const f = fixture();
  const props = { profileId: 'one', profile: null, loadingIdentity: { id: 'one', stageName: 'Aria', photoUrl: '/card.jpg' } };
  assert.doesNotMatch(JSON.stringify(opening(f.render(props))), /card\.jpg/);
  const pending = f.render(props);
  assert.match(JSON.stringify(opening(pending)), /Aria/);
  assert.equal(viewer(pending).props.hidden, true);
  assert.deepEqual(f.events, ['show']);
});

test('switching dancers immediately replaces the visible identity and waits for matching details', () => {
  const f = fixture();
  const first = { profileId: 'one', profile: { id: 'one', stage_name: 'Old', initialPhotoUrl: '/old.jpg' }, prewarm: true, onClose() {} };
  viewer(f.render(first)).props.onReady(); f.render(first);
  const next = { ...first, profileId: 'two', loadingIdentity: { id: 'two', stageName: 'New' } };
  const pending = f.render(next);
  assert.equal(pending.props['aria-label'], 'New’s full profile');
  assert.doesNotMatch(JSON.stringify(opening(pending)), /old\.jpg/);
  assert.equal(viewer(pending).props.hidden, true);
  viewer(pending).props.onReady(); f.render(next);
  assert.equal(viewer(f.render(first)).props.hidden, true);
  assert.deepEqual(f.events, ['show', 'focus', 'focus']);
});

test('Back and Escape can dismiss a pending profile, and late readiness cannot reopen it', () => {
  const f = fixture();
  let closed = 0, prevented = 0;
  const props = { profileId: 'one', profile: null, loadingIdentity: { id: 'one', stageName: 'One' }, prewarm: true, onClose: () => closed++ };
  const pending = f.render(props);
  opening(pending).props.children[0].props.onClick();
  f.render({ ...props, profileId: '' });
  viewer(pending).props.onReady();
  assert.equal(f.dialog.open, false);
  const idle = f.render({ ...props, profileId: '' });
  assert.equal(viewer(idle).props.hidden, true);
  assert.ok(!opening(idle));
  f.render(props).props.onCancel({ preventDefault: () => prevented++ });
  assert.equal(closed, 2); assert.equal(prevented, 1);
});

test('a failed load returns to the dashboard and a retry uses a fresh frame', () => {
  const f = fixture();
  let id = 'one';
  const props = () => ({ profileId: id, profile: null, prewarm: true, onClose() {}, onError: () => { id = ''; } });
  const pending = f.render(props());
  viewer(pending).props.onError();
  assert.ok(!opening(f.render(props())));
  assert.equal(f.dialog.open, false);
  id = 'one';
  const retry = f.render(props());
  assert.equal(f.dialog.open, true);
  assert.notEqual(viewer(retry).key, viewer(pending).key);
  assert.equal(viewer(retry).props.hidden, true);
});

test('idle prewarming keeps the roster visible', () => {
  const f = fixture();
  const props = { profile: null, onClose() {} };
  assert.equal(viewer(f.render(props)), null);
  const idle = f.render({ ...props, prewarm: true });
  assert.equal(viewer(idle).type, 'iframe');
  assert.equal(viewer(idle).props.hidden, true);
  assert.ok(!opening(idle));
  assert.equal(f.dialog.open, false);
});
