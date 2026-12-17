import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import feedback from '../public/profile-action-feedback.js';

function surface() {
  const notices = [], timers = new Map(), listeners = new Map();
  let timerId = 0;
  const events = {
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); },
  };
  const win = { ...events, innerWidth: 360, innerHeight: 780,
    setTimeout(fn, delay) { timers.set(++timerId, { fn, delay }); return timerId; },
    clearTimeout: id => timers.delete(id),
  };
  const doc = { ...events, defaultView: win, body: { appendChild: node => notices.push(node) },
    createElement: () => ({ style: {}, attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      getBoundingClientRect: () => ({ width: 76, height: 28 }),
      remove() { notices.splice(notices.indexOf(this), 1); },
    }),
  };
  const button = { isConnected: true, ownerDocument: doc, getClientRects: () => [1],
    getBoundingClientRect: () => ({ left: 300, right: 344, top: 300, bottom: 344, height: 44 }),
  };
  return { button, doc, notices, timers, listeners };
}

test('Going confirmation appears beside the tapped button and expires after 2 seconds', () => {
  const f = surface();
  assert.equal(f.notices.length, 0);
  feedback.show(f.button, 'I’m Going');
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].textContent, 'I’m Going');
  assert.equal(f.notices[0].attributes.role, 'status');
  assert.equal(f.notices[0].style.left, '216px');
  assert.equal(f.notices[0].style.top, '308px');
  const timer = [...f.timers.values()][0];
  assert.equal(timer.delay, 2000);
  timer.fn();
  assert.equal(f.notices.length, 0);
  assert.equal(f.timers.size, 0);
  assert.equal(f.listeners.size, 0);
});

test('a new action replaces the old confirmation; scrolling and explicit dismissal remove it', () => {
  const f = surface();
  feedback.show(f.button, 'Following');
  feedback.show(f.button, 'I’m Going');
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].textContent, 'I’m Going');
  assert.equal(f.timers.size, 1);
  f.listeners.get('scroll')();
  assert.equal(f.notices.length, 0);
  feedback.show(f.button, 'Following');
  feedback.dismiss();
  assert.equal(f.notices.length, 0);
  assert.equal(f.listeners.size, 0);
});

test('closed or hidden profiles get no floating confirmation and edge positions stay on screen', () => {
  const f = surface();
  f.button.isConnected = false;
  feedback.show(f.button, 'Following');
  assert.equal(f.notices.length, 0);
  f.button.isConnected = true;
  f.button.getClientRects = () => [];
  feedback.show(f.button, 'Following');
  assert.equal(f.notices.length, 0);
  f.button.getClientRects = () => [1];
  f.button.getBoundingClientRect = () => ({ left: 4, right: 48, top: 760, bottom: 804, height: 44 });
  feedback.show(f.button, 'I’m Going');
  assert.equal(f.notices[0].style.left, '56px');
  assert.equal(f.notices[0].style.top, '744px');
  feedback.dismiss();
});

test('a confirmed follow stays visible when the saved card has been removed', () => {
  const f = surface();
  f.button.isConnected = false;
  feedback.show(f.button, 'Unfollowed', true);
  assert.equal(f.notices.length, 1);
  assert.equal(f.notices[0].className, 'dancr-notice');
  assert.equal(f.notices[0].attributes.role, 'status');
  assert.equal(f.notices[0].textContent, 'Unfollowed');
  assert.equal(f.listeners.has('scroll'), true, 'Viewport fallback stays clear of controls on scroll');
  [...f.timers.values()][0].fn();
  assert.equal(f.notices.length, 0);
});

function extract(path, start, end) {
  const source = readFileSync(path, 'utf8');
  const first = source.indexOf(start), last = source.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first);
  return source.slice(first, last);
}

function actionSurface({ selected = true, reduced = false, feed = false } = {}) {
  const frames = [], effects = [];
  const animate = name => (keyframes, options) => {
    const effect = { name, keyframes, options, currentTime: 0, cancel() { this.cancelled = true; this.oncancel(); } };
    effects.push(effect);
    return effect;
  };
  const check = { animate: animate('check'), ownerSVGElement: { animate: animate('icon') } }, count = { animate: animate('count') };
  const button = {
    ownerDocument: { defaultView: {
      matchMedia: () => ({ matches: reduced }), requestAnimationFrame: callback => frames.push(callback),
    } },
    animate: animate('button'), isConnected: true, selected, dataset: { profile: 'Ty' },
    getAttribute: () => String(button.selected),
    querySelector: selector => selector.includes('path') ? check : feed ? count : null,
    closest: () => feed ? null : { querySelector: selector => { button.metric = selector; return count; } },
  };
  return { button, effects, paint() { frames.splice(0).forEach(callback => callback()); } };
}

for (const metric of ['going', 'followers']) for (const feed of [false, true]) {
  test(`${metric} presses, rebounds and draws the check before a white confirmation (feed=${feed})`, () => {
    const f = actionSurface({ feed });
    const confirm = feedback.selectionTap(f.button, true);
    f.paint();
    assert.deepEqual(f.effects.map(effect => effect.name), ['button', 'check']);
    const scales = f.effects[0].keyframes.map(frame => Number(frame.scale));
    assert.ok(scales[1] < 1 && scales[2] > 1 && scales.at(-1) === 1);
    assert.equal(f.effects[1].options.fill, 'backwards');
    assert.equal(f.effects[1].keyframes[0].strokeDashoffset, '24');
    assert.equal(f.effects[1].keyframes.at(-1).strokeDashoffset, '0');
    confirm(metric);
    f.paint();
    assert.deepEqual(f.effects.map(effect => effect.name), ['button', 'check', 'check', 'count']);
    const highlight = f.effects[2].keyframes[1];
    assert.equal(highlight.filter, 'drop-shadow(0 0 3px #fff)');
    assert.equal(highlight.stroke, '#fff');
    assert.ok(f.effects[2].options.delay > 0);
    if (!feed) assert.equal(f.button.metric, `[data-profile-metric="${metric}"] dd`);
    assert.ok(f.effects.every(effect => effect.options.duration <= 250));
  });
}

test('saving a club springs the check and glows white only after confirmation', () => {
  const f = actionSurface();
  f.button.dataset = { venueFollow: 'Club' };
  const confirm = feedback.selectionTap(f.button, true);
  f.paint();
  assert.deepEqual(f.effects.map(effect => effect.name), ['button', 'check']);
  confirm();
  f.paint();
  assert.equal(f.effects[2].name, 'icon');
  assert.ok(Number(f.effects[2].keyframes[1].scale) > 1);
  assert.equal(f.effects[2].keyframes.at(-1).scale, '1');
  assert.equal(f.effects[3].keyframes[1].filter, 'drop-shadow(0 0 3px #fff)');
});

test('a slower confirmation glows immediately and leaves an unchanged count alone', () => {
  const f = actionSurface();
  const confirm = feedback.selectionTap(f.button, true);
  f.paint();
  f.effects[0].currentTime = 250;
  confirm();
  f.paint();
  assert.equal(f.effects[2].options.delay, 0);
  assert.equal(f.effects.length, 3);
});

test('a media follow can receive its new icon one frame after the profile', () => {
  const f = actionSurface({ selected: false });
  const confirm = feedback.selectionTap(f.button, true);
  f.paint();
  assert.deepEqual(f.effects, []);
  f.button.selected = true;
  f.paint();
  assert.deepEqual(f.effects.map(effect => effect.name), ['button', 'check']);
  confirm();
  f.paint();
  assert.equal(f.effects[2].keyframes[1].stroke, '#fff');
});

test('selection feedback skips reduced motion, closed or reused profiles and rollbacks', () => {
  for (const options of [{ reduced: true }, { selected: false }, { closed: true }, { reused: true }, { hidden: true }]) {
    const f = actionSurface(options);
    const confirm = feedback.selectionTap(f.button, true);
    confirm?.('going');
    if (options.closed) f.button.isConnected = false;
    if (options.reused) f.button.dataset.profile = 'Sky';
    if (options.hidden) f.button.ownerDocument.hidden = true;
    f.paint();
    f.paint();
    assert.deepEqual(f.effects, []);
  }
});

test('undo cancels running effects and a late save cannot light up a new selection', () => {
  const f = actionSurface();
  const stale = feedback.selectionTap(f.button, true);
  f.paint();
  f.button.selected = false;
  assert.equal(feedback.selectionTap(f.button, false), undefined);
  assert.ok(f.effects.every(effect => effect.cancelled));
  f.paint();
  assert.ok(f.effects[2].options.duration < f.effects[0].options.duration);
  assert.ok(f.effects[2].keyframes.every(frame => Number(frame.scale) <= 1));
  f.button.selected = true;
  feedback.selectionTap(f.button, true);
  stale('followers');
  f.paint();
  assert.deepEqual(f.effects.map(effect => effect.name), ['button', 'check', 'button', 'button', 'check']);
});

function recordSelection(motion) {
  return (anchor, selected) => {
    motion.push(['tap', anchor, selected]);
    if (selected) return metric => motion.push(['confirmed', anchor, metric]);
  };
}

for (const action of ['follow', 'going']) for (const selected of [false, true]) for (const succeeds of [false, true]) {
  test(`public profile ${action} ${selected ? 'removal' : 'selection'} ${succeeds ? 'confirms only after saving' : 'never confirms a failed save'}`, async () => {
    let resolve, reject;
    const response = new Promise((yes, no) => { resolve = yes; reject = no; });
    const notices = [], motion = [], button = {};
    const context = vm.createContext({
      Error, AbortController, mountedRef: { current: true }, savedLoaded: true, dancerId: 'dancer',
      followAbortRef: { current: null }, followInFlightRef: { current: false },
      goingAbortRef: { current: null }, goingInFlightRef: { current: false },
      saved: { following: selected, notificationsEnabled: selected, goingShiftIds: selected ? ['shift'] : [] },
      readBrowserAuthSession: () => ({ account: { id: 'guest' } }),
      setSaved: update => { context.saved = update(context.saved); },
      setStatus() {}, setFollowSaving() {}, setGoingSaving() {}, setFollowerCount() {}, setNotificationCount() {}, setGoingCount() {}, setFollowedBy() {}, offerPushNotifications() {},
      readConfirmedFollowerCount: data => data.followerCount, readConfirmedNotificationCount: () => 1, readConfirmedGoingCount: data => data.goingCount,
      postAction: () => response, postGoingAction: () => response,
      goingCount: 0, followerCount: 0,
      profileActionFeedback: {
        dismiss() {}, show: (anchor, text) => notices.push({ anchor, text }),
        selectionTap: recordSelection(motion),
      },
    });
    const code = extract('app/dancers/[slug]/DancerProfileActions.tsx', '  async function updateFollow(', '  async function postGoingAction(');
    vm.runInContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context);
    const pending = action === 'follow' ? context.updateFollow(button) : context.updateGoing('shift', button);
    assert.equal(notices.length, 0);
    const expectedMotion = [['tap', button, !selected]];
    assert.deepEqual(motion, expectedMotion);
    if (succeeds) resolve({ following: !selected, going: !selected, followerCount: 1, goingCount: 1 });
    else reject(new Error('Save failed'));
    await pending;
    if (succeeds && !selected) expectedMotion.push(['confirmed', button, action === 'going' ? 'going' : 'followers']);
    assert.deepEqual(motion, expectedMotion);
    assert.equal(notices.length, succeeds ? 1 : 0);
    if (succeeds) {
      assert.equal(notices[0].anchor, button);
      assert.equal(notices[0].text, action === 'follow' ? (selected ? 'Unfollowed' : 'Following') : (selected ? 'Removed' : 'I’m Going'));
    }
  });
}

for (const selected of [false, true]) for (const succeeds of [false, true]) {
  test(`discovery profile going ${selected ? 'removal' : 'selection'} ${succeeds ? 'confirms' : 'reports an error without confirming'}`, async () => {
    let resolve, reject;
    const response = new Promise((yes, no) => { resolve = yes; reject = no; });
    const notices = [], errors = [], motion = [];
    const button = {
      dataset: { profile: 'Ty', shiftId: 'shift' }, classList: { toggle() {} },
      setAttribute(key, value) { this[key] = value; }, getAttribute(key) { return this[key]; },
    };
    const context = vm.createContext({
      window: { MyDancrActionFeedback: {
        dismiss() {}, show: (anchor, text) => notices.push({ anchor, text }),
        selectionTap: recordSelection(motion),
      } },
      document: { getElementById: () => null }, findProfile: () => ({ shiftId: 'shift', name: 'Ty', scheduled: true }),
      authSession: null, goingWrites: new Map(), goingReads: new Map(), customerSavedStateVersion: 0,
      goingTonightSavedByProfile: { shift: selected }, goingTonightByProfile: {}, tonightInterestCount: () => 2,
      profileActionButtonMarkup: () => '', syncHomeFeedActionButtons() {}, citySelect: { value: 'Las Vegas' },
      recordLiveEvent() {}, postOptionalAuthJson: () => response, showToast: text => errors.push(text),
    });
    vm.runInContext(extract('src/live-shell/app/23-events.js', '    async function saveProfileGoing(', '    profileModal.addEventListener('), context);
    const pending = context.saveProfileGoing(button);
    assert.equal(button['aria-pressed'], String(!selected));
    assert.equal(notices.length, 0);
    assert.deepEqual(motion, [['tap', button, !selected]]);
    if (succeeds) resolve({ going: !selected, goingCount: 2 });
    else reject(new Error('Save failed'));
    await pending;
    const expectedMotion = [['tap', button, !selected]];
    assert.equal(button['aria-pressed'], String(succeeds ? !selected : selected));
    if (succeeds && !selected) expectedMotion.push(['confirmed', button, undefined]);
    assert.deepEqual(motion, expectedMotion);
    assert.equal(notices.length, succeeds ? 1 : 0);
    assert.equal(errors.length, succeeds ? 0 : 1);
    if (succeeds) assert.deepEqual(notices[0], { anchor: button, text: selected ? 'Removed' : 'I’m Going' });
  });
}
