import { fetchSessionMedia } from '../src/lib/dancr/browser-session.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as gridLoading from '../src/lib/defer-media-load.ts';
import { compileVip } from './helpers/vip-dashboard-fixture.mjs';

test('native card photos settle cached, slow and failed images without losing the card', () => {
  for (const cached of [true, false]) {
    const image = Object.assign(new EventTarget(), {
      complete: cached, naturalWidth: cached ? 320 : 0, style: {}, dataset: {}, hasAttribute: name => name === 'data-vip-photo',
    });
    const cleanup = gridLoading.revealGridPhoto(image);
    assert.equal(image.style.visibility, cached ? '' : 'hidden');
    assert.equal(image.dataset.vipPhotoReady, cached ? 'true' : undefined);
    image.complete = true;
    image.naturalWidth = 320;
    image.dispatchEvent(new Event('load'));
    assert.equal(image.style.visibility, '');
    assert.equal(image.dataset.vipPhotoReady, 'true');
    image.naturalWidth = 0;
    image.dispatchEvent(new Event('error'));
    assert.equal(image.style.visibility, 'hidden');
    assert.equal(image.dataset.vipPhotoReady, undefined);
    cleanup();
    image.naturalWidth = 320;
    image.dispatchEvent(new Event('load'));
    assert.equal(image.style.visibility, 'hidden');
  }
});

test('VIP photos defer private requests, preserve authorization, and clean up loaded blobs', async () => {
  let effect, notify, accessToken = "vip-token", id = "guest"; const element = {}, calls = [], revoked = [], states = [];
  class Observer { constructor(callback) { notify = callback; } observe(target) { assert.equal(target, element); } disconnect() {} }
  const read = () => ({ accessToken, account: { id, role: "customer" }, refreshToken: "refresh-token" });
  const request = async (url, options) => { calls.push({ url, options }); return { ok: true, blob: async () => ({}) }; };
  const Photo = compileVip('app/vip/VipDancerPhoto.tsx', {
    react: { useRef: initial => ({ current: initial ?? element }), useEffect: callback => { effect = callback; }, useState: initial => { const index = states.length; states.push(initial); return [initial, value => { states[index] = value; }]; } },
    '@/src/lib/defer-media-load': { ...gridLoading, deferMediaLoad: (node, load, options) => gridLoading.deferMediaLoad(node, load, { ...options, Observer }) },
    '@/src/lib/dancr/browser-session': { fetchSessionMedia: (...args) => fetchSessionMedia(...args, read, request), readBrowserAuthSession: read },
  }, {
    setTimeout, clearTimeout, URL: { createObjectURL: () => 'blob:authorized', revokeObjectURL: value => revoked.push(value) },
  }).default;
  const render = (eager = false, photoUrl = '/api/internal/avatar/dancer', gridIndex) => Photo({ gridIndex, dancer: { stage_name: 'Aria', photoUrl }, width: 56, height: 72, eager });
  const tree = render(); assert.equal(tree.props.ref.current, element); assert.equal(tree.props.style.height, 72);
  assert.equal(tree.props.children, undefined);
  let cleanup = effect(); assert.equal(calls.length, 0);
  notify([{ target: element, isIntersecting: true }]); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1); assert.equal(calls[0].options.headers.authorization, 'Bearer vip-token');
  assert.equal(calls[0].options.headers['x-dancr-refresh-token'], 'refresh-token');
  assert.equal(states[0].source, calls[0].url); assert.equal(states[0].blobUrl, 'blob:authorized'); cleanup();
  assert.equal(calls[0].options.signal.aborted, true); assert.deepEqual(revoked, ['blob:authorized']);
  render(); cleanup = effect(); id = "other"; notify([{ target: element, isIntersecting: true }]);
  assert.equal(calls.length, 1, 'an account change while off-screen prevents a late authenticated fetch'); cleanup();
  id = "guest"; render(true); cleanup = effect();
  assert.equal(calls.length, 2, 'the featured row starts its private fetch without waiting for an intersection');
  assert.equal(calls[1].options.priority, 'high');
  await new Promise(resolve => setImmediate(resolve)); cleanup();
  const portrait = '/api/internal/photo/main?width=320&vipVenueId=club&dancerId=dancer';
  render(true, portrait, 6); cleanup = effect();
  assert.equal(calls.length, 2);
  notify([{ target: element, isIntersecting: true }]); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls[2].url, portrait);
  assert.equal(calls[2].options.headers.authorization, 'Bearer vip-token');
  cleanup();
  render(false, portrait, 5); cleanup = effect();
  assert.equal(calls[3].options.priority, 'auto', 'the second row starts immediately at normal priority');
  await new Promise(resolve => setImmediate(resolve)); cleanup();
  render(); cleanup = effect(); accessToken = "renewed";
  notify([{ target: element, isIntersecting: true }]); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls[4].options.headers.authorization, 'Bearer renewed');
  assert.equal(states[0].blobUrl, 'blob:authorized');
  cleanup();
});

test("private media discards late blobs after switching venues and retries a token renewal only once", async () => {
  const url = "/api/internal/photo/test";
  const original = { accessToken: "token", account: { id: "user" }, vipNavigation: { venueId: "a" } };
  let current = original, calls = 0;
  const load = change => fetchSessionMedia(url, original, new AbortController().signal, false, () => current, async () => {
    calls++;
    return { ok: true, blob: async () => { change(); return "photo"; } };
  });
  assert.equal(await load(() => { current = { ...original, vipNavigation: { venueId: "b" } }; }), null);
  assert.equal(calls, 1);
  current = original;
  assert.equal(await load(() => { current = { ...original, accessToken: "renewed" }; }), "photo");
  assert.equal(calls, 3);
  assert.equal(await load(() => { current = { ...original, accessToken: String(calls) }; }), null);
  assert.equal(calls, 5);
});
