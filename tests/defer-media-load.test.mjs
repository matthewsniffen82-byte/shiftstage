import assert from 'node:assert/strict';
import test from 'node:test';
import { activateGridPhoto, deferMediaLoad } from '../src/lib/defer-media-load.ts';

test('deferred responsive portraits start once near the viewport, with candidates before the fallback', () => {
  const original = globalThis.IntersectionObserver;
  const writes = [];
  const photo = {
    dataset: { gridSrc: '/small', gridSrcset: '/portrait 640w' },
    set loading(value) { writes.push(value); },
    set srcset(value) { writes.push(value); },
    set src(value) { writes.push(value); },
  };
  let notify;
  globalThis.IntersectionObserver = class {
    constructor(callback) { notify = callback; }
    observe(target) { assert.equal(target, photo); }
    disconnect() {}
  };
  try {
    const cancel = activateGridPhoto(photo);
    notify([{ target: photo, isIntersecting: false }]);
    assert.deepEqual(writes, []);
    cancel();
    notify([{ target: photo, isIntersecting: true }]);
    assert.deepEqual(writes, []);
    activateGridPhoto(photo);
    notify([{ target: photo, isIntersecting: true }]);
    notify([{ target: photo, isIntersecting: true }]);
    assert.deepEqual(writes, ['eager', '/portrait 640w', '/small']);
    assert.deepEqual(photo.dataset, {});
  } finally {
    if (original) globalThis.IntersectionObserver = original;
    else delete globalThis.IntersectionObserver;
  }
});

test('one observer serves a long grid and drops cancelled and completed entries', () => {
  const observers = [], loaded = [];
  class Observer {
    constructor(cb) { this.notify = cb; this.targets = new Set(); observers.push(this); }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); this.done = true; }
  }
  const grid = Array.from({length: 100}, () => ({}));
  const stop = grid.map((target, i) => deferMediaLoad(target, () => loaded.push(i), { Observer }));
  assert.equal(observers.length, 1);
  stop[0]();
  const show = target => ({target, isIntersecting:true});
  observers[0].notify([show(grid[0]), show(grid[2]), show(grid[2])]);
  assert.deepEqual(loaded, [2]);
  assert.equal(observers[0].targets.size, 98);
  stop.forEach(fn => fn());
  assert.ok(observers[0].done);
  observers[0].notify(grid.map(show));
  assert.deepEqual(loaded, [2]);
});

test('authenticated media does not fetch until near the viewport and starts only once', () => {
  const element = {}, observers = [];
  class Observer {
    constructor(callback, options) { this.callback = callback; this.options = options; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
  }
  let loads = 0;
  const cancel = deferMediaLoad(element, () => loads++, { Observer });
  assert.equal(loads, 0);
  const observer = observers[0];
  assert.equal(observer.target, element);
  assert.equal(observer.options.rootMargin, '480px 0px');
  observer.callback([{ target: element, isIntersecting: false }]); assert.equal(loads, 0);
  observer.callback([{ target: element, isIntersecting: true }]); assert.equal(loads, 1);
  observer.callback([{ target: element, isIntersecting: true }]); assert.equal(loads, 1);
  assert.equal(observer.disconnected, true); cancel();

  const cancelPending = deferMediaLoad(element, () => loads++, { Observer });
  cancelPending(); observers[1].callback([{ target: element, isIntersecting: true }]);
  assert.equal(loads, 1, 'unmounted cards cannot start a late authenticated request');
});

test('priority media and browsers without observation load immediately', () => {
  let loads = 0;
  class Observer { constructor() { throw new Error('priority media should not observe'); } }
  deferMediaLoad({}, () => loads++, { eager: true, Observer })();
  deferMediaLoad(null, () => loads++, { Observer })();
  deferMediaLoad({}, () => loads++, { Observer: undefined })();
  assert.equal(loads, 3);
});
