import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

function events() {
  const handlers = new Map();
  return {
    addEventListener(name, fn) { handlers.set(name, fn); },
    removeEventListener(name, fn) { if (handlers.get(name) === fn) handlers.delete(name); },
    emit(name, event = {}) { return handlers.get(name)?.({ target: this, ...event }); },
  };
}

function fixture({ reduced = true } = {}) {
  const timers = new Map(), notices = [];
  let id = 0;
  const viewport = { ...events(), width: 360, height: 780 };
  const win = {
    ...events(), visualViewport: viewport, queueMicrotask,
    getComputedStyle: () => ({ position: 'fixed', getPropertyValue: () => '0px' }),
    setTimeout(fn, delay) { timers.set(++id, { fn, delay }); return id; },
    clearTimeout: token => timers.delete(token),
    requestAnimationFrame: fn => { fn(); },
    matchMedia: () => ({ matches: reduced }),
  };
  const doc = {
    ...events(), defaultView: win, body: { appendChild: node => notices.push(node) },
    getElementById: name => name === 'discoveryTabs' && {
      getClientRects: () => [1], getBoundingClientRect: () => ({ top: 700, bottom: 770 }),
    },
    createElement: () => ({
      ...events(), ownerDocument: doc, style: {}, attributes: {}, children: [],
      setAttribute(name, value) { this.attributes[name] = value; },
      animate() {}, contains(node) { return this.children.includes(node); },
      getBoundingClientRect: () => ({ width: 140, height: 42 }),
      remove() { notices.splice(notices.indexOf(this), 1); },
      appendChild(node) { this.children.push(node); },
    }),
  };
  vm.runInNewContext(readFileSync(new URL('../public/profile-action-feedback.js', import.meta.url), 'utf8'), { window: win, document: doc });
  function expire(delay) {
    assert.equal(timers.size, 1);
    const [token, timer] = [...timers][0];
    assert.equal(timer.delay, delay);
    timers.delete(token);
    timer.fn();
  }
  return { doc, win, viewport, notices, timers, expire, ...win.MyDancrActionFeedback };
}

test('a single accessible notice uses the right duration and follows the visual viewport', () => {
  const { toast, doc, viewport, notices, expire } = fixture();
  for (const [tone, delay] of [['success', 2000], ['info', 3000], ['warning', 3000], ['error', 5000]]) {
    toast('Message', { tone });
    const first = notices[0];
    toast('Message', { tone });
    assert.equal(notices[0], first);
    assert.equal(notices.length, 1);
    const node = notices[0];
    assert.equal(node.attributes.role, 'status');
    assert.equal(node.attributes['aria-live'], 'polite');
    assert.equal(node.attributes['aria-atomic'], 'true');
    assert.equal(node.attributes['data-tone'], tone);
    assert.equal(node.style.top, '646px');
    viewport.height = 430;
    viewport.emit('resize');
    assert.equal(node.style.top, '376px');
    doc.elementFromPoint = (x, y) => y > 395 ? { closest: () => ({ getBoundingClientRect: () => ({ height: 50, top: 395 }) }) } : null;
    doc.emit('scroll');
    assert.equal(node.style.top, '343px');
    expire(delay);
    assert.equal(notices.length, 0);
    viewport.height = 780;
    delete doc.elementFromPoint;
  }
});

test('important notices queue once, newer results replace stale actions and Undo runs only once', async () => {
  const { toast, notices, expire, timers } = fixture();
  const restored = [];
  toast('Problem', { tone: 'error' });
  toast('Removed', { key: 'a', undo: () => restored.push('a') });
  toast('Removed', { key: 'b', undo: () => restored.push('b') });
  toast('Restored', { key: 'a' });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].textContent, 'Problem');
  expire(5000);
  assert.equal(notices[0].textContent, 'Restored');
  expire(2000);
  const undo = notices[0].children[0];
  assert.equal(undo.textContent, 'Undo');
  notices[0].emit('focusin');
  assert.equal(timers.size, 0);
  await undo.emit('click');
  await undo.emit('click');
  assert.deepEqual(restored, ['b']);
  assert.equal(notices.length, 0);
});

test('swipe dismisses, animation exits in 150ms and reduced motion skips it', () => {
  for (const reduced of [true, false]) {
    const { toast, notices, expire } = fixture({ reduced });
    toast('Saved');
    const node = notices[0];
    node.emit('pointerdown', { pointerId: 1, clientX: 5, clientY: 5 });
    node.emit('pointerup', { pointerId: 1, clientX: 55, clientY: 5 });
    if (!reduced) {
      assert.equal(node.attributes['data-leaving'], '');
      expire(150);
    }
    assert.equal(notices.length, 0);
  }
});

test('Undo remains available on scroll, failures get an error and leaving the page clears the queue', async () => {
  const { show, toast, doc, notices, win, timers } = fixture();
  const anchor = { ownerDocument: doc, isConnected: true, getClientRects: () => [1],
    getBoundingClientRect: () => ({ left: 280, right: 320, top: 110, bottom: 150, height: 40 }) };
  show(anchor, 'Removed', true, { undo() { throw Error(); } });
  assert.equal(notices[0].style.left, '132px');
  anchor.isConnected = false;
  doc.emit('scroll');
  assert.equal(notices[0].style.top, '646px');
  await notices[0].children[0].emit('click');
  assert.equal(notices[0].attributes['data-tone'], 'error');
  toast('Please retry', { tone: 'warning' });
  win.emit('pagehide');
  assert.equal(notices.length, 0);
  assert.equal(timers.size, 0);
});

test('field errors reuse live signup feedback and clear profile errors when typing', () => {
  const { doc } = fixture();
  const source = readFileSync(new URL('../src/live-shell/app/01-user-agent.js', import.meta.url), 'utf8');
  const field = { ...doc.createElement(), getClientRects: () => [1], closest: () => null,
    focus() { doc.activeElement = this; }, after(error) { this.error = error; },
    getAttribute(name) { return this.attributes[name]; }, removeAttribute(name) { delete this.attributes[name]; },
  };
  field.setAttribute('aria-describedby', 'hint');
  doc.getElementById = () => field;
  const context = vm.createContext({ document: doc });
  vm.runInContext(source.slice(source.indexOf('    function showFieldError('), source.indexOf('    function showCardQrNotice(')), context);
  context.showFieldError('stageName', 'Enter a name');
  assert.equal(doc.activeElement, field);
  assert.equal(field.error.textContent, 'Enter a name');
  assert.equal(field.attributes['aria-describedby'], 'hint stageName-feedback');
  assert.equal(field.attributes['aria-invalid'], 'true');
  field.emit('input');
  assert.equal(field.attributes['aria-describedby'], 'hint');
  assert.equal(field.attributes['aria-invalid'], undefined);
  let shown;
  field.form = { showFieldFeedback(input, message) { shown = { input, message }; } };
  context.showFieldError('confirmPassword', 'Passwords do not match');
  assert.deepEqual(shown, { input: field, message: 'Passwords do not match' });
});
