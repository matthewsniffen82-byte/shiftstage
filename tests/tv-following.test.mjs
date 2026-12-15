import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { compile, fixture, id, row, publication } from './helpers/discovery-fixture.mjs';
import { publicVideoLoaders } from './helpers/public-video-loaders.mjs';

const date = day => new Date(Date.UTC(2026, 9, day)).toISOString();
const follow = n => ({ customer_id: id(99), dancer_id: id(n) });
const options = { city: 'All cities', filter: 'following', limit: 1 };

test('Following orders across cities by publication, scopes cursors to the viewer and rechecks unfollows', async () => {
  const candidates = [
    row(1, { freshAt: date(1), performanceScore: 100 }),
    row(2, { freshAt: date(2), performanceScore: 1, city: 'Miami' }),
    row(3, { freshAt: date(3) }),
  ];
  const f = fixture(candidates);
  f.data.mydancr_tv_videos.push(...candidates.map(publication));
  const context = await f.service.discoveryContext(f.admin, f.request(id(50), id(51), 'valid'));
  const guest = await f.service.discoveryContext(f.admin, f.request());
  f.data.follows.push(follow(1), follow(2), { ...follow(3), customer_id: id(98) });
  const tv = compile('src/lib/dancr/discovery-tv.ts', {
    './discovery-service': f.service,
    './tv': { getPublicMyDancrTvFeed: async (_, scope) => {
      assert.equal(scope.filter, 'following');
      assert.equal(scope.city, 'All cities');
      return candidates.filter(v => scope.candidateVideoIds.includes(v.id) &&
        scope.followingDancerIds.includes(v.dancerId));
    } },
  });
  const page = (cursor, viewer = context) => tv.getRankedTvPage(f.admin, viewer, { ...options, cursor });
  const first = await page();
  assert.equal(first.videos[0].id, id(2));
  assert.equal((await page(first.nextCursor)).videos[0].id, id(1));
  assert.equal((await page(undefined, guest)).videos.length, 0);
  await assert.rejects(page(first.nextCursor, guest), { status: 409 });
  f.data.follows.shift();
  const next = await page(first.nextCursor);
  assert.equal(next.videos.length, 0);
  assert.notEqual(next.followingVersion, first.followingVersion);
  f.data.follows.push(follow(3));
  assert.equal((await page()).videos[0].id, id(3));
  candidates.push(row(4, { freshAt: date(4), dancerId: id(2) }));
  f.data.mydancr_tv_videos.push(publication(candidates.at(-1)));
  assert.equal((await page()).videos[0].id, id(4));
  assert.equal(f.calls.length, 0, 'no global rankings for Following');
});

test('only approved, currently public videos count for the feed and its indicator', async () => {
  const f = fixture();
  const tv = compile('src/lib/dancr/discovery-tv.ts', { './discovery-service': f.service, './tv': {} });
  const context = await f.service.discoveryContext(f.admin, f.request(id(50), id(51), 'valid'));
  const status = () => tv.getFollowingTvStatus(f.admin, context.userId);
  assert.equal((await status()).publishedAt, '');
  f.data.follows.push(...Array.from({ length: 101 }, (_, i) => follow(i + 1)));
  f.data.mydancr_tv_videos.push(publication(row(1, { freshAt: date(1) })), publication(row(101, { freshAt: date(2) })));
  const invalid = [{ status: 'pending' }, { 'dancer_profiles.is_public': false },
    { 'dancer_profiles.status': 'suspended' }, { 'dancer_profiles.verification_status': 'pending' },
    { 'dancer_profiles.disabled_at': date(1) }, { expires_at: date(1) },
    { published_at: '2099-01-01T00:00:00Z' }, { duration_seconds: 31 }];
  invalid.forEach((patch, i) => f.data.mydancr_tv_videos.push({ ...publication(row(2 + i, { freshAt: date(3) })), ...patch }));
  const latest = await status();
  assert.equal(latest.publishedAt, date(2));
  const { snapshot, followed } = await f.service.discoverySnapshot(f.admin, context, { surface: 'tv', ...options });
  assert.deepEqual([...snapshot.ordered_ids], [id(101), id(1)]);
  assert.equal(f.service.followingVersion(followed), latest.followingVersion);
});

test('Following ignores public preloads and drops stale responses after leaving TV', async () => {
  const { context: c, requests } = publicVideoLoaders();
  c.results.dataset.tvFeed = 'following';
  c.ALL_CITIES = 'All cities';
  const pages = [];
  c.homeTvFeeds = { received: payload => pages.push(payload) };
  c.homeTvLandingPreload.takePayload = () => assert.fail('public preload used');
  const loading = c.loadHomeTvFeed('Vegas', '', '');
  const url = new URL(requests[0].url, 'https://example.test');
  assert.equal(url.searchParams.get('filter'), 'following');
  assert.equal(url.searchParams.get('city'), 'All cities');
  requests[0].resolve([{ id: id(3), dancer: { stageName: 'A' }, videoUrl: '/3' }]);
  assert.equal(await loading, true);
  assert.equal(pages[0].videos[0].id, id(3));
  const pending = c.loadHomeTvFeed('Vegas', '', '');
  c.deactivateHomeTvFeed();
  await pending;
  assert.equal(pages.length, 1);
});

function controller() {
  const source = readFileSync('src/live-shell/app/25-events.js', 'utf8');
  const code = source.slice(source.indexOf('    function createHomeTvFeeds('), source.indexOf('    const homeTvFeeds ='));
  const dot = { hidden: true };
  const buttons = ['for-you', 'following'].map(tvMode => ({
    dataset: { tvMode }, querySelector: () => dot,
    setAttribute(key, value) { this[key] = value; }, getAttribute(key) { return this[key]; },
  }));
  const storage = new Map(), renders = [], loads = [];
  let click, timer;
  const c = {
    update: { hidden: true, addEventListener(_, fn) { this.click = fn; } },
    homeTvFeedRequest: 1, homeTvFeedAbort: null, homeTvApprovedCount: null,
    homeTvVisitId: 'original', crypto: { randomUUID: () => 'new-visit' },
    homeTvFeedVenueId: '', homeTvFeedSelectedVideoId: '',
    loadHomeTvFeed(city, club, video, options) {
      c.homeTvFeedRequest++;
      loads.push({ city, club, video, ...options });
    },
    control: { hidden: true, querySelector: () => buttons[1], querySelectorAll: () => buttons,
      addEventListener(_, fn) { click = i => fn({ target: { closest: () => buttons[i] } }); } },
    document: { hidden: false, addEventListener() {} },
    window: { setTimeout(fn) { timer = fn; return 1; }, clearTimeout() { timer = null; }, addEventListener() {} },
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    authSession: { account: { id: 'a' } }, isCustomerSession: () => !!c.authSession,
    requireCustomerAccountForProfileAction: () => !!c.authSession,
    results: { dataset: {} }, activeTab: 'tv', citySelect: { value: 'Vegas' },
    homeTvFeedStatus: 'ready', homeTvFeedCity: 'Vegas', homeTvFeedVideos: [], homeTvFeedNextCursor: null,
    deactivateHomeTvFeed() { c.feeds.leave(); },
    renderHomeTvFeed(city) { c.homeTvFeedCity = city; renders.push(c.results.dataset.tvFeed); c.feeds.sync(); },
    AbortController, discoveryRequestHeaders: () => ({}),
    status: { ok: true, publishedAt: date(1), followingVersion: 'v1' },
    fetchJson: async () => c.status,
  };
  vm.runInNewContext(code + 'this.feeds = createHomeTvFeeds(control, update);', c);
  c.feeds.sync();
  return { c, dot, buttons, renders, loads, click, tick: () => timer() };
}

test('accepting a TV update starts a new ranking and keeps paging on it without resetting the directory', async () => {
  const candidates = [row(1)];
  const f = fixture(candidates);
  const source = readFileSync('src/live-shell/app/02-discovery-ranking.js', 'utf8');
  const { c } = controller();
  c.crypto.randomUUID = () => id(50);
  vm.runInNewContext(source.slice(0, source.indexOf('    function recordDiscoveryEvent(')), c);
  const snapshot = async (cursor = '') => {
    const headers = c.discoveryRequestHeaders('tv');
    const request = f.request(headers['x-discovery-session'], headers['x-discovery-visit']);
    const context = await f.service.discoveryContext(f.admin, request);
    return f.service.discoverySnapshot(f.admin, context, { surface: 'tv', city: 'Vegas', filter: 'for-you' }, cursor);
  };
  const original = await snapshot();
  candidates.push(row(2));
  assert.equal((await snapshot()).snapshot.id, original.snapshot.id);
  c.crypto.randomUUID = () => id(51);
  c.homeTvApprovedCount = 1;
  c.feeds.publication('Vegas', '', 2, date(2));
  c.update.click();
  const fresh = await snapshot();
  assert.ok(fresh.snapshot.ordered_ids.includes(id(2)));
  assert.equal((await snapshot('rank1:' + fresh.snapshot.id + ':1')).offset, 1);
  assert.equal(c.discoveryRequestHeaders()['x-discovery-visit'], id(50));
});

test('For You offers new videos once per update and only replaces the feed on request', () => {
  for (const [count, published] of [[4, 1], [3, 2]]) {
    const { c, loads, renders } = controller();
    c.homeTvFeedVenueId = 'club';
    c.homeTvFeedSelectedVideoId = 'video';
    c.feeds.publication('Vegas', 'club', 3, date(1));
    c.homeTvApprovedCount = 3;
    c.feeds.publication('Vegas', 'club', 3, date(1));
    assert.equal(c.update.hidden, true);
    c.feeds.publication('Vegas', 'club', count, date(published));
    assert.equal(c.update.hidden, false);
    assert.equal(c.homeTvVisitId, 'original');
    assert.deepEqual(renders, []);
    assert.deepEqual(loads, []);
    c.update.click();
    c.update.click();
    assert.equal(c.homeTvVisitId, 'new-visit');
    assert.deepEqual(loads, [{ city: 'Vegas', club: 'club', video: 'video', refresh: true }]);
    c.homeTvFeedStatus = 'ready';
    c.feeds.sync();
    assert.equal(c.update.hidden, true);
  }
});

test('TV updates stay with the loaded feed and are hidden outside TV and on errors', () => {
  const { c, loads } = controller();
  c.homeTvApprovedCount = 0;
  c.feeds.publication('Miami', '', 1, date(1));
  c.feeds.publication('Vegas', 'other', 1, date(1));
  assert.equal(c.update.hidden, true);
  c.feeds.publication('Vegas', '', 1, date(1));
  assert.equal(c.update.hidden, false);
  c.feeds.leave();
  assert.equal(c.update.hidden, true);
  c.homeTvFeedStatus = 'error';
  c.feeds.sync();
  assert.equal(c.update.hidden, true);
  c.update.click();
  assert.deepEqual(loads, []);
});

test('Following offers new posts only on its own feed and leaves For You ranking alone', async () => {
  const { c, loads, click, tick } = controller();
  await tick();
  assert.equal(c.update.hidden, true);
  click(1);
  c.feeds.received({ videos: [{ publishedAt: date(1) }], followingVersion: 'v1' });
  c.feeds.sync();
  c.homeTvApprovedCount = 3;
  c.feeds.publication('Vegas', '', 4, date(2));
  assert.equal(c.update.hidden, true);
  c.status.publishedAt = date(2);
  await tick();
  assert.equal(c.update.hidden, false);
  assert.deepEqual(loads, []);
  c.update.click();
  assert.equal(c.homeTvVisitId, 'original');
  assert.equal(c.update.hidden, true);
  assert.equal(loads.length, 1);
  click(0);
  assert.equal(c.homeTvVisitId, 'new-visit');
  assert.equal(c.update.hidden, true);
});

test('switching feeds moves the selected state between For You and Following', () => {
  const { buttons, click } = controller();
  const pressed = () => buttons.map(button => button['aria-pressed']);
  assert.deepEqual(pressed(), ['true', 'false']);
  click(1);
  assert.deepEqual(pressed(), ['false', 'true']);
  click(0);
  assert.deepEqual(pressed(), ['true', 'false']);
});

test('new posts light the indicator without interrupting playback, while follow edits rebuild Following', async () => {
  const { c, dot, buttons, renders, click, tick } = controller();
  await tick();
  assert.equal(dot.hidden, false);
  click(1);
  assert.equal(buttons[1]['aria-pressed'], 'true');
  c.feeds.received({ videos: [{ publishedAt: date(1) }], followingVersion: 'v1' });
  c.feeds.sync();
  assert.equal(dot.hidden, true);
  c.status.publishedAt = date(2);
  await tick();
  assert.equal(dot.hidden, false);
  assert.deepEqual(renders, ['following']);
  c.status.followingVersion = 'v2';
  await tick();
  c.feeds.followsChanged();
  click(0);
  assert.deepEqual(renders, ['following', 'following', 'following', 'for-you']);
});

test('account switches clear personal videos, keep separate seen times and gate signed-out viewers', async () => {
  const { c, dot, renders, click, tick } = controller();
  click(1);
  c.feeds.received({ videos: [{ publishedAt: date(1) }], followingVersion: 'v1' });
  c.homeTvFeedVideos = [{ id: id(1) }];
  c.authSession.account.id = 'b';
  c.feeds.sync();
  assert.equal(c.homeTvFeedVideos.length, 0);
  assert.equal(c.results.dataset.tvFeed, undefined);
  await tick();
  assert.equal(dot.hidden, false);
  c.authSession.account.id = 'a';
  c.feeds.sync();
  await tick();
  assert.equal(dot.hidden, true);
  c.authSession = null;
  c.feeds.sync();
  click(1);
  assert.deepEqual(renders, ['following']);
});
