import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { dashboardHarness, compileVip, venues, dancers, state, guest } from './helpers/vip-dashboard-fixture.mjs';
import * as helpers from '../src/lib/dancr/vip-dashboard.ts';
import * as types from '../src/lib/dancr/vip-types.ts';

test('VIP refresh lives beside the title and keeps the current tab and club', async () => {
  const ui = dashboardHarness({ initialVenueId: venues[1].id });
  await ui.settle();
  ui.navigate('account');
  await ui.settle();
  const refresh = () => ui.nodes().find(node => node.props?.label === 'Refresh VIP dashboard');
  const titleRow = ui.nodes().find(node => node.props?.className === 'dashboard-identity-row');
  assert.equal(titleRow.props.children.at(-1), refresh());
  const calls = ui.calls.length;
  refresh().props.onClick();
  ui.render();
  assert.equal(refresh().props.busy, true);
  await ui.settle();
  assert.equal(refresh().props.busy, false);
  assert.ok(ui.calls.length > calls);
  assert.equal(ui.nodes().find(node => node.props?.id === 'vip-panel-account').props.hidden, false);
  assert.equal(ui.nodes().find(node => node.type === 'select').props.value, venues[1].id);
  ui.unmount();
});

class PublicApiError extends Error { constructor(code, message, status) { super(message); this.code = code; this.status = status; } }
const service = compileVip('src/lib/dancr/vip.ts', {
  '../api-error-policy': { PublicApiError },
  './internal-main-photo': { internalMainPhotos: async () => new Map() },
});
function database({ failure = null, extraRequests = [] } = {}) {
  const calls = [], now = Date.now();
  const row = (id, status, changes = {}) => ({ id, user_id: guest.id, venue_id: venues[0].id, status, starts_at: new Date(now + 3600000).toISOString(), created_at: new Date(now + Number(id) * 1000).toISOString(), ...changes });
  const rows = [...extraRequests, row('1', 'confirmed'), row('2', 'confirmed', { starts_at: new Date(now - 3600000).toISOString() }),
    row('3', 'pending', { user_id: 'other-guest' }), row('4', 'pending', { venue_id: venues[1].id }),
    ...Array.from({ length: 60 }, (_, i) => row(String(i + 10), 'pending'))];
  const client = {
    from(table) {
      const call = { table, steps: [] }; calls.push(call);
      let result = table === 'venue_vip_members' ? venues.map(v => ({ user_id: guest.id, active: true, display_name: v.guestName, nickname: 'Friday regular', venue: { ...v, is_active: true, owner: { role: 'venue', account_state: 'active' } } })) : [...rows];
      let options, range, limit;
      const chain = {
        in(key, values) { result = result.filter(row => values.includes(row[key])); call.steps.push(["in", key, values]); return chain; },
        is(key, value) { result = result.filter(row => row[key] === value); return chain; },
        select(columns, nextOptions = {}) { options = nextOptions; call.steps.push(['select', columns, options]); return chain; },
        eq(key, value) { result = result.filter(row => row[key] === value); call.steps.push(['eq', key, value]); return chain; },
        lte(key, value) { result = result.filter(row => row[key] <= value); call.steps.push(["lte", key, value]); return chain; },
      gt(key, value) { result = result.filter(row => row[key] > value); call.steps.push(['gt', key, value]); return chain; },
        order(key, options = {}) { result.sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (options.ascending === false ? -1 : 1)); call.steps.push(['order', key, options]); return chain; },
        range(start, end) { range = [start, end]; return chain; }, limit(value) { limit = value; return chain; },
        maybeSingle() { return Promise.resolve({ data: result[0] || null, error: failure }); },
        then(resolve, reject) { return Promise.resolve({ error: table === 'venue_vip_requests' ? failure : null, count: result.length,
          data: options?.head ? null : range ? result.slice(range[0], range[1] + 1) : limit ? result.slice(0, limit) : result }).then(resolve, reject); },
      };
      return chain;
    },
    async rpc(name, args) { calls.push({ rpc: name, args }); return { data: dancers, error: failure }; },
  };
  return { client, calls };
}
test('VIP overview counts the entire scoped history and promotes only the next future confirmed visit', async () => {
  const db = database();
  const result = await service.getVipState(db.client, guest.id, new URLSearchParams({ view: 'overview' }));
  assert.equal(result.summary.pending, 60); assert.equal(result.summary.upcoming, 1); assert.equal(result.summary.nextVisit.id, '1');
  assert.equal(result.requests.length, 0); assert.equal(result.dancers.length, 0); assert.ok(!db.calls.some(c => c.rpc));
  for (const call of db.calls.filter(c => c.table === 'venue_vip_requests')) {
    assert.ok(call.steps.some(s => s[0] === 'eq' && s[1] === 'user_id' && s[2] === guest.id));
    assert.ok(call.steps.some(s => s[0] === 'eq' && s[1] === 'venue_id' && s[2] === venues[0].id));
  }
});
test('VIP requests filter on the server before pagination, with accurate totals and no roster read', async () => {
  const db = database();
  const first = await service.getVipState(db.client, guest.id, new URLSearchParams({ view: 'requests', status: 'pending' }));
  const second = await service.getVipState(db.client, guest.id, new URLSearchParams({ view: 'requests', status: 'pending', page: '1' }));
  assert.equal(first.requestCount, 60); assert.equal(first.requests.length, 50); assert.equal(first.hasMore, true);
  assert.equal(second.requestCount, 60); assert.equal(second.requests.length, 10); assert.equal(second.hasMore, false);
  assert.equal(new Set([...first.requests, ...second.requests].map(r => r.id)).size, 60);
  assert.ok(first.requests.every(r => r.status === 'pending' && r.user_id === guest.id && r.venue_id === venues[0].id));
  assert.ok(!db.calls.some(c => c.rpc));
});
test('opening an email shows the requested visit and View all returns to its club', async () => {
  const requestId = '12345678-1234-4123-8123-123456789abc';
  const visit = { id: requestId, status: 'confirmed' };
  const app = dashboardHarness({ search: '?requestId=' + requestId, hash: '#vip-requests', request: async url => {
    const query = new URL(url, 'https://example.test').searchParams;
    return { ...state(venues[1].id), requests: query.get('requestId') === requestId ? [visit] : [] };
  } });
  await app.settle();
  assert.equal(app.requests().props.requests[0].id, requestId);
  assert.equal(app.requests().props.venueName, venues[1].name);
  const all = app.nodes().find(node => node.type === 'button' && node.props.children === 'View all requests');
  all.props.onClick(); await app.settle();
  const query = new URL(app.calls.at(-1).url, 'https://example.test').searchParams;
  assert.equal(query.get('venueId'), venues[1].id);
  assert.equal(query.get('requestId'), null);
  assert.equal(query.get('view'), 'requests');
  app.unmount();
});

test('an emailed visit loads its current status from the correct club regardless of list position', async () => {
  const requestId = '12345678-1234-4123-8123-123456789abc';
  const query = new URLSearchParams({ view: 'requests', requestId });
  const request = { id: requestId, status: 'confirmed', user_id: guest.id, venue_id: venues[1].id };
  const read = row => service.getVipState(database({ extraRequests: [row] }).client, guest.id, query);
  const visit = await read(request);
  assert.equal(visit.selectedVenueId, venues[1].id);
  assert.deepEqual([...visit.requests], [request]);
  for (const other of [{ ...request, user_id: 'another-guest' }, { ...request, venue_id: 'former-club' }]) {
    await assert.rejects(read(other), error => error.status === 404);
  }
});

test('planner and account read only the data needed for that section and retain legacy API compatibility', async () => {
  for (const view of ['plan', 'account', '']) {
    const db = database(); const result = await service.getVipState(db.client, guest.id, new URLSearchParams({ view, venueId: venues[1].id }));
    assert.equal(result.selectedVenueId, venues[1].id);
    assert.equal(Object.hasOwn(result.venues[0], 'nickname'), false);
    assert.doesNotMatch(JSON.stringify(result), /Friday regular/);
    assert.ok(db.calls.filter(c => c.table === 'venue_vip_members').every(c => c.steps.every(step => step[0] !== 'select' || !/nickname/.test(step[1]))));
    assert.equal(db.calls.some(c => c.table === 'venue_vip_requests'), view !== 'account');
    assert.equal(db.calls.some(c => c.rpc === 'vip_eligible_dancers'), view !== 'account');
    if (view !== 'account') assert.equal(db.calls.find(c => c.rpc).args.p_venue, venues[1].id);
  }
});
test('every VIP dashboard response excludes private venue labels, even with an overbroad database result', async () => {
  for (const view of ['overview', 'dancers', 'plan', 'requests', 'account', '']) {
    const db = database();
    const result = await service.getVipState(db.client, guest.id, new URLSearchParams({ view }));
    assert.doesNotMatch(JSON.stringify(result), /nickname|Friday regular/);
    assert.ok(db.calls.filter(call => call.table === 'venue_vip_members').every(call =>
      call.steps.every(step => step[0] !== 'select' || !/nickname/.test(step[1]))));
  }
});

test('invalid filters, inaccessible venues, and data failures cannot appear as successful empty sections', async () => {
  for (const [params, status] of [[{ view: 'unknown' }, 400], [{ status: 'anything' }, 400], [{ view: 'requests', page: '-1' }, 400], [{ view: 'plan', venueId: 'private-other-venue' }, 403]]) {
    const db = database(); await assert.rejects(service.getVipState(db.client, guest.id, new URLSearchParams(params)), e => e.status === status);
    assert.ok(!db.calls.some(c => c.rpc || c.table === 'venue_vip_requests'));
  }
  for (const view of ['overview', 'plan', 'requests']) {
    const db = database({ failure: new Error('database unavailable') });
    await assert.rejects(service.getVipState(db.client, guest.id, new URLSearchParams({ view })), /database unavailable/);
  }
});
test('every dancer filter excludes off-shift dancers and stale selections are removed', () => {
  assert.deepEqual(helpers.filterVipDancers(dancers, '', 'all', []).map(d => d.id), ['dancer-1', 'dancer-3']);
  assert.deepEqual(helpers.filterVipDancers(dancers, '  NOV ', 'selected', ['dancer-2']).map(d => d.id), []);
  assert.equal(helpers.filterVipDancers(dancers, 'Nova', 'working', []).length, 0);
  const draft = { selected: ['dancer-2', 'removed'], date: '2027-01-15', time: '21:30' };
  assert.deepEqual(helpers.reconcileVipDraft(draft, dancers), { ...draft, selected: [] });
  assert.equal(helpers.isVipRequestable({ working_now: true, canRequest: false }), false);
  assert.equal(helpers.isVipRequestable({ canRequest: true }), false);
});
test('following and previously-requested categories combine with search independently of selections', () => {
  const roster = dancers.map((dancer, i) => ({ ...dancer, following: i !== 2, previouslyRequested: i !== 0 }));
  assert.deepEqual(helpers.filterVipDancers(roster, '', 'following', ['dancer-3']).map(d => d.id), ['dancer-1']);
  assert.deepEqual(helpers.filterVipDancers(roster, '', 'previous', []).map(d => d.id), ['dancer-3']);
  assert.deepEqual(helpers.filterVipDancers(roster, '  nov ', 'previous', ['dancer-1']).map(d => d.id), []);
  assert.equal(helpers.filterVipDancers(roster, 'Sapphire', 'following', ['dancer-3']).length, 0);
});

test('forged and stale off-shift drafts cannot submit or edit a VIP request', async () => {
  const ui = dashboardHarness({ hash: '#vip-plan' }); await ui.settle();
  ui.planner().props.onChange({ selected: ['dancer-1', 'dancer-2'], date: '2027-01-15', time: '21:30' }); ui.render();
  await ui.planner().props.onSubmit(); await ui.settle();
  assert.equal(ui.calls.some(call => call.options.method === 'POST' || call.options.method === 'PUT'), false);
  assert.deepEqual([...ui.planner().props.draft.selected], ['dancer-1']);
  assert.match(renderToStaticMarkup(ui.tree()), /Only dancers working now at this club can be requested/);
  ui.unmount();
});
test('VIP sections retain independent venue drafts, support deep links, and reset pagination on status changes', async () => {
  const ui = dashboardHarness({ hash: '#vip-account' }); await ui.settle();
  assert.equal(ui.nodes().find(n => n.props?.id === 'vip-panel-account').props.hidden, false);
  ui.navigate('plan'); await ui.settle();
  const draft = { selected: ['dancer-1'], date: '2027-01-15', time: '21:30' };
  ui.planner().props.onChange(draft); ui.render(); ui.navigate('requests'); await ui.settle();
  ui.nodes().find(n => n.type === 'select' && n.props.value === 'all').props.onChange({ target: { value: 'confirmed' } }); await ui.settle();
  assert.match(ui.calls.at(-1).url, /status=confirmed&page=0/);
  ui.navigate('plan'); await ui.settle(); assert.deepEqual(ui.planner().props.draft, draft);
  const switchVenue = value => ui.nodes().find(n => n.type === 'select' && n.props.value.startsWith('venue-')).props.onChange({ target: { value } });
  switchVenue(venues[1].id); await ui.settle(); assert.equal(ui.planner().props.draft.selected.length, 0);
  switchVenue(venues[0].id); await ui.settle(); assert.deepEqual(ui.planner().props.draft, draft);
  assert.equal(ui.writes.at(-1), '#vip-plan'); ui.unmount();
});

test('activation opens the invited venue planner even when the guest has an older membership', async () => {
  const ui = dashboardHarness({ hash: '#vip-plan', initialVenueId: venues[1].id }); await ui.settle();
  assert.equal(ui.planner().props.venue.id, venues[1].id);
  assert.ok(ui.calls.every(call => new URL(call.url, 'https://example.test').searchParams.get('venueId') === venues[1].id));
  ui.unmount();
});
test('failed submissions preserve the draft and retry identity; successful retry opens pending requests and clears it', async () => {
  let attempts = 0;
  const ui = dashboardHarness({ request: async (_url, options) => {
    if (options.method === 'POST' && ++attempts === 1) throw new Error('Response lost. Please try again.'); return state();
  } });
  await ui.settle(); ui.navigate('plan'); await ui.settle();
  const draft = { selected: ['dancer-1'], date: '2027-01-15', time: '21:30' };
  ui.planner().props.onChange(draft); ui.render(); await ui.planner().props.onSubmit(); await ui.settle();
  assert.match(renderToStaticMarkup(ui.tree()), /Response lost/); assert.deepEqual(ui.planner().props.draft, draft);
  assert.equal(ui.planner().props.submitError, 'Response lost. Please try again.');
  assert.ok(!ui.nodes().some(node => node.props?.className === 'dashboard-retry'), 'a failed send should not offer a data refresh');
  assert.equal(ui.nodes().some(node => node.props?.id === 'vip-confirmation'), false);
  assert.equal(ui.feedbackEvents.length, 0);
  await ui.planner().props.onSubmit(); await ui.settle();
  const posts = ui.calls.filter(c => c.options.method === 'POST').map(c => JSON.parse(c.options.body));
  assert.equal(posts.length, 2); assert.equal(posts[0].requestId, posts[1].requestId);
  assert.equal(posts[0].venueId, venues[0].id); assert.deepEqual(posts[0].dancerIds, ['dancer-1']);
  assert.match(ui.calls.at(-1).url, /view=requests.*status=pending/); assert.equal(ui.writes.at(-1), '#vip-requests');
  assert.equal(posts[0].notes, undefined);
  assert.match(renderToStaticMarkup(ui.tree()), /Request sent to The Velvet Room\. Awaiting club confirmation\./);
  assert.deepEqual(ui.feedbackEvents.map(event => [event.type, event.id]), [['scroll', 'vip-confirmation'], ['focus', 'vip-confirmation']]);
  assert.equal(ui.feedbackEvents[0].options.block, 'start'); assert.equal(ui.feedbackEvents[1].options.preventScroll, true);
  ui.advance(10000);
  const confirmation = ui.nodes().find(node => node.props?.id === 'vip-confirmation');
  assert.equal(confirmation.props.role, 'status'); assert.equal(confirmation.props.tabIndex, -1);
  assert.equal(confirmation.props['data-tone'], 'success');
  assert.equal(confirmation.props['data-request-sent'], true);
  assert.match(renderToStaticMarkup(confirmation), /<svg[^>]*aria-hidden="true"/);
  assert.doesNotMatch(renderToStaticMarkup(confirmation), /vip-confirmation-check/);
  assert.equal(ui.feedbackEvents.length, 2, 'rerenders must not pull the guest back to the confirmation');
  ui.nodes().find(node => node.props?.['aria-label'] === 'Dismiss confirmation').props.onClick(); ui.render();
  assert.equal(ui.nodes().some(node => node.props?.id === 'vip-confirmation'), false);
  ui.navigate('plan'); await ui.settle(); assert.equal(ui.planner().props.draft.selected.length, 0); assert.equal(ui.planner().props.draft.notes, undefined); ui.unmount();
});
test('sending waits for server success and keeps the confirmation visible while requests refresh', async () => {
  let completeSend, completeRefresh;
  const ui = dashboardHarness({ hash: '#vip-plan', request: (url, options) => {
    if (options.method === 'POST') return new Promise(resolve => { completeSend = resolve; });
    if (url.includes('view=requests')) return new Promise(resolve => { completeRefresh = resolve; });
    return Promise.resolve(state());
  } });
  await ui.settle();
  ui.planner().props.onChange({ selected: ['dancer-1'], date: '2027-01-15', time: '21:30' }); ui.render();
  const sent = ui.planner().props.onSubmit(); ui.render();
  assert.match(renderToStaticMarkup(ui.tree()), /Sending request/);
  assert.equal(ui.nodes().some(node => node.props?.id === 'vip-confirmation'), false);
  await ui.planner().props.onSubmit();
  assert.equal(ui.calls.filter(call => call.options.method === 'POST').length, 1);
  completeSend({}); await sent; await ui.settle();
  assert.match(renderToStaticMarkup(ui.tree()), /Request sent to The Velvet Room/);
  assert.equal(ui.feedbackEvents.length, 2);
  completeRefresh(state()); await ui.settle();
  assert.match(renderToStaticMarkup(ui.tree()), /Awaiting club confirmation/);
  assert.equal(ui.feedbackEvents.length, 2);
  ui.unmount();
});
test('a slow scheduled refresh keeps the request list visible and shows its new status without an updating banner', async () => {
  let finish;
  const visit = { id: 'my-visit', status: 'pending', starts_at: '2099-05-06T01:00:00Z' };
  const ui = dashboardHarness({ hash: '#vip-requests', request: () => new Promise(resolve => { finish = resolve; }) });
  finish(state(venues[0].id, { requests: [visit] })); await ui.settle();
  ui.advance(60000); ui.tick(); await ui.settle();
  assert.ok(ui.requests());
  assert.equal(ui.nodes().some(node => node.props?.className === 'vip-updating'), false);
  assert.equal(ui.nodes().find(node => node.props?.label === 'Refresh VIP dashboard').props.busy, false);
  const calls = ui.calls.length;
  ui.event('focus'); assert.equal(ui.calls.length, calls);
  finish(state(venues[0].id, { requests: [{ ...visit, status: 'confirmed' }] })); await ui.settle();
  assert.deepEqual([...ui.requests().props.confirmed], ['my-visit']);
  ui.unmount();
});

test('VIP confirmation highlights a newly accepted request once across refreshes and sections', async () => {
  let status = 'pending';
  const ui = dashboardHarness({ hash: '#vip-requests', request: async () => {
    const visit = { id: 'my-visit', status, starts_at: '2099-05-06T01:00:00Z' };
    return state(venues[0].id, { requests: [visit], summary: { nextVisit: status === 'confirmed' ? visit : null } });
  } });
  await ui.settle();
  assert.equal(ui.requests().props.confirmed.length, 0);
  status = 'confirmed';
  ui.advance(60000); ui.tick(); await ui.settle();
  assert.deepEqual([...ui.requests().props.confirmed], ['my-visit']);
  ui.advance(60000); ui.tick(); await ui.settle();
  assert.equal(ui.requests().props.confirmed.length, 0);
  ui.navigate('overview'); await ui.settle();
  assert.equal(ui.requests().props.confirmed.length, 0);
  ui.unmount();
});

test('late responses cannot replace another section or disclose data after the active account changes', async () => {
  const pending = [];
  const ui = dashboardHarness({ request: (_url, options) => new Promise(resolve => pending.push({ resolve, signal: options.signal })) });
  ui.navigate('requests'); assert.equal(pending[0].signal.aborted, true);
  pending[1].resolve(state()); await ui.settle();
  pending[0].resolve(state('venue-1', { venues: [{ ...venues[0], name: 'Stale venue data' }] })); await ui.settle();
  assert.doesNotMatch(renderToStaticMarkup(ui.tree()), /Stale venue data/);
  ui.navigate('plan'); ui.session({ id: 'different-account' });
  pending[2].resolve(state('venue-1', { dancers: [{ id: 'secret', stage_name: 'Other account roster' }] })); await ui.settle();
  assert.equal(ui.planner(), undefined); ui.unmount(); assert.equal(pending[2].signal.aborted, true);
});
test('switching venues after an uncertain submission preserves each venue’s retry identity', async () => {
  const ui = dashboardHarness({ request: async (url, options) => {
    if (options.method === 'POST') throw new Error('Response lost');
    return state(new URL(url, 'https://example.test').searchParams.get('venueId') || venues[0].id);
  } });
  await ui.settle(); ui.navigate('plan'); await ui.settle();
  const draft = { selected: ['dancer-1'], date: '2027-01-15', time: '21:30' };
  ui.planner().props.onChange(draft); ui.render(); await ui.planner().props.onSubmit(); await ui.settle();
  const switchVenue = value => ui.nodes().find(n => n.type === 'select' && n.props.value.startsWith('venue-')).props.onChange({ target: { value } });
  switchVenue(venues[1].id); await ui.settle(); ui.planner().props.onChange(draft); ui.render();
  await ui.planner().props.onSubmit(); await ui.settle();
  switchVenue(venues[0].id); await ui.settle(); await ui.planner().props.onSubmit(); await ui.settle();
  const posts = ui.calls.filter(c => c.options.method === 'POST').map(c => JSON.parse(c.options.body));
  assert.equal(posts[0].requestId, posts[2].requestId); assert.notEqual(posts[0].requestId, posts[1].requestId); ui.unmount();
});
test('planner labels current availability honestly, shows venue-local time, and prevents adding an eleventh dancer', () => {
  const Planner = compileVip('app/vip/VipPlan.tsx', {
    '@/src/lib/dancr/vip-types': types, '@/src/lib/dancr/vip-dashboard': helpers,
    './VipDancerPhoto': { __esModule: true, ...compileVip('app/vip/VipDancerPhoto.tsx') },
  }).default;
  const roster = Array.from({ length: 11 }, (_, i) => ({ id: String(i), stage_name: `Dancer ${i}`, working_now: true, photoUrl: i === 0 ? '/api/media/dancer-photo?path=approved.jpg' : null }));
  const html = renderToStaticMarkup(React.createElement(Planner, { venue: venues[0], dancers: roster, draft: { ...helpers.emptyVipDraft(), selected: roster.slice(0, 10).map(d => d.id) }, onChange() {}, onSubmit: async () => {}, onFollow: async () => {}, followPending: [], busy: false }));
  assert.match(html, /America\/Los Angeles time/); assert.doesNotMatch(html, /Affiliated · off shift/);
  assert.match(html, /Only dancers working now at this club can be requested/);
  assert.match(html, /Send request to club/); assert.match(html, /Club confirmation required/);
  assert.match(html, /Limit reached. Remove a dancer to add another/);
  assert.equal((html.match(/type="checkbox" disabled=""/g) || []).length, 1);
  assert.match(html, /aria-label="Remove Dancer 0 from request"/);
  assert.match(html, /src="\/api\/media\/dancer-photo\?path=approved.jpg"/);
  const photos = html.match(/class="vip-avatar"[^>]*><img [^>]*>/g);
  assert.equal(photos.length, 2, 'the roster and selected summary both render the saved photo');
  assert.match(photos[0], /loading="eager"/);
  assert.match(photos[0], /fetchPriority="high"/i);
  assert.match(photos[1], /loading="lazy"/, 'the hidden selection stays off the opening queue');
});

test('VIP follows save, survive section reloads, and remove without changing the visit draft', async () => {
  const saved = new Set();
  const ui = dashboardHarness({ hash: '#vip-plan', request: async (url, options) => {
    if (url === '/api/customer/follows') {
      const { dancerId, following } = JSON.parse(options.body);
      if (following) saved.add(dancerId); else saved.delete(dancerId);
      return { ok: true, following };
    }
    return state(venues[0].id, { dancers: dancers.map(dancer => ({ ...dancer, following: saved.has(dancer.id), profileHref: `/dancers/${dancer.id}` })) });
  } });
  await ui.settle();
  const draft = { selected: ['dancer-1'], date: '2027-01-15', time: '21:30' };
  ui.planner().props.onChange(draft); ui.render();
  await ui.planner().props.onFollow(ui.planner().props.dancers[0]); await ui.settle();
  assert.equal(ui.planner().props.dancers[0].following, true);
  assert.deepEqual(ui.planner().props.draft, draft);
  ui.navigate('requests'); await ui.settle(); ui.navigate('plan'); await ui.settle();
  assert.equal(ui.planner().props.dancers[0].following, true);
  await ui.planner().props.onFollow(ui.planner().props.dancers[0]); await ui.settle();
  assert.equal(ui.planner().props.dancers[0].following, false);
  assert.deepEqual(ui.planner().props.draft, draft);
  assert.deepEqual(ui.calls.filter(call => call.options.method === 'POST').map(call => JSON.parse(call.options.body)), [
    { dancerId: 'dancer-1', following: true }, { dancerId: 'dancer-1', following: false },
  ]);
  ui.unmount();
});

test('following failures remain retryable and duplicate clicks cannot send competing writes', async () => {
  let rejectFollow;
  const ui = dashboardHarness({ hash: '#vip-plan', request: (url, options) => options.method === 'POST'
    ? new Promise((_, reject) => { rejectFollow = reject; }) : Promise.resolve(state()) });
  await ui.settle();
  const request = ui.planner().props.onFollow(dancers[0]); ui.render();
  assert.deepEqual(Array.from(ui.planner().props.followPending), ['dancer-1']);
  await ui.planner().props.onFollow(dancers[0]);
  assert.equal(ui.calls.filter(call => call.options.method === 'POST').length, 1);
  rejectFollow(new Error('Could not save following')); await request; await ui.settle();
  assert.match(renderToStaticMarkup(ui.tree()), /Could not save following/);
  assert.notEqual(ui.planner().props.dancers[0].following, true);
  assert.equal(ui.planner().props.followPending.length, 0);
  ui.unmount();
});

test('late following responses are ignored after an account change and unmount aborts them', async () => {
  let resolveFollow;
  const ui = dashboardHarness({ hash: '#vip-plan', request: (_url, options) => options.method === 'POST'
    ? new Promise(resolve => { resolveFollow = resolve; }) : Promise.resolve(state()) });
  await ui.settle();
  const request = ui.planner().props.onFollow(dancers[0]); ui.session({ id: 'different-account' });
  resolveFollow({ following: true }); await request; await ui.settle();
  assert.notEqual(ui.planner().props.dancers[0].following, true);
  ui.session(guest);
  const second = ui.planner().props.onFollow(dancers[0]); ui.unmount();
  assert.equal(ui.calls.at(-1).options.signal.aborted, true);
  resolveFollow({ following: true }); await second;
});

test('VIP follow controls use the public follow endpoint without writing notification preferences', async () => {
  for (const following of [false, true]) {
    let saved = { ...dancers[0], following };
    const ui = dashboardHarness({ hash: '#vip-plan', request: async (url, options) => {
      if (options.method === 'POST') {
        const input = JSON.parse(options.body); saved = { ...saved, ...input }; return input;
      }
      return state(venues[0].id, { dancers: [saved] });
    } });
    await ui.settle();
    await ui.planner().props.onFollow(ui.planner().props.dancers[0]); await ui.settle();
    assert.equal(helpers.isVipFollowing(ui.planner().props.dancers[0]), !following);
    const writes = ui.calls.filter(call => call.options.method === 'POST');
    assert.deepEqual(writes.map(call => call.url), ['/api/customer/follows']);
    assert.deepEqual(JSON.parse(writes.at(-1).options.body), { dancerId: saved.id, following: !following });
    ui.navigate('requests'); await ui.settle(); ui.navigate('plan'); await ui.settle();
    assert.equal(helpers.isVipFollowing(ui.planner().props.dancers[0]), !following);
    await ui.planner().props.onFollow(ui.planner().props.dancers[0]); await ui.settle();
    assert.equal(ui.planner().props.dancers[0].following, following);
    assert.ok(writes.every(call => !call.url.includes("preferences")));
    assert.equal(ui.calls.at(-1).url, '/api/customer/follows'); ui.unmount();
  }
});

test('failed following removals preserve all saved preferences and retry only the following write', async () => {
  let fail = true;
  const ui = dashboardHarness({ hash: '#vip-plan', request: async (url, options) => {
    if (url === '/api/customer/follows') { if (fail) throw new Error('Could not remove dancer'); return { following: false }; }
    return state(venues[0].id, { dancers: [{ ...dancers[0], following: true }] });
  } });
  await ui.settle();
  await ui.planner().props.onFollow(ui.planner().props.dancers[0]); await ui.settle();
  assert.equal(ui.planner().props.dancers[0].following, true);
  assert.equal(helpers.isVipFollowing(ui.planner().props.dancers[0]), true);
  assert.equal(ui.planner().props.followPending.length, 0);
  assert.match(renderToStaticMarkup(ui.tree()), /Could not remove dancer/);
  fail = false;
  await ui.planner().props.onFollow(ui.planner().props.dancers[0]); await ui.settle();
  assert.equal(helpers.isVipFollowing(ui.planner().props.dancers[0]), false);
  assert.deepEqual(ui.calls.filter(call => call.options.method === 'POST').map(call => call.url),
    ['/api/customer/follows', '/api/customer/follows']);
  assert.equal(ui.planner().props.dancers[0].following, false);
  ui.unmount();
});

test('follow removals never issue a second write if the account changes or the dashboard unmounts', async () => {
  for (const unmount of [false, true]) {
    let resolveFollow;
    const ui = dashboardHarness({ hash: '#vip-plan', request: (url, options) => options.method === 'POST'
      ? new Promise(resolve => { resolveFollow = resolve; })
      : Promise.resolve(state(venues[0].id, { dancers: [{ ...dancers[0], following: true }] })) });
    await ui.settle();
    const pending = ui.planner().props.onFollow(ui.planner().props.dancers[0]);
    if (unmount) ui.unmount(); else ui.session({ id: 'other-account' });
    resolveFollow({ following: false }); await pending;
    assert.equal(ui.calls.filter(call => call.options.method === 'POST').length, 1);
    if (!unmount) ui.unmount();
  }
});

test('profile links, selection checkboxes, and following buttons are independent card controls', async () => {
  let draft = helpers.emptyVipDraft(); const follows = [];
  const Planner = compileVip('app/vip/VipPlan.tsx', { react: { useState: initial => [initial, () => {}], useRef: initial => ({ current: initial }), useEffect() {} },
    '@/src/lib/dancr/vip-types': types, '@/src/lib/dancr/vip-dashboard': helpers }).default;
  const roster = dancers.map(dancer => ({ ...dancer, profileHref: `/dancers/${dancer.id}` }));
  const props = { venue: venues[0], dancers: roster, draft, onChange: next => { draft = next; }, onSubmit: async () => {},
    onFollow: async dancer => { follows.push(dancer.id); }, followPending: [], busy: false };
  const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(nodes)] : [];
  const tree = Planner(props), cards = nodes(tree).filter(node => node.type === 'article');
  assert.equal(cards.length, 2); assert.equal(nodes(tree).some(node => node.type === 'textarea'), false);
  const card = cards[0], link = nodes(card).find(node => node.type === 'a');
  const checkbox = nodes(card).find(node => node.props?.type === 'checkbox');
  const following = nodes(card).find(node => node.type === 'button');
  const profileUrl = new URL(link.props.href, 'https://mydancr.test');
  assert.equal(profileUrl.pathname, '/');
  assert.equal(profileUrl.searchParams.get('profile'), 'dancer-1');
  assert.equal(link.props.target, undefined);
  assert.ok(nodes(link).some(node => node.props?.children === 'Open profile'));
  assert.equal(nodes(link).some(node => node.type === 'button' || node.type === 'input'), false);
  assert.equal(card.props.onClick, undefined); assert.equal(typeof link.props.onClick, 'function');
  await following.props.onClick({ currentTarget: following }); assert.deepEqual(follows, ['dancer-1']); assert.equal(draft.selected.length, 0);
  checkbox.props.onChange({ target: { checked: true } }); assert.deepEqual(Array.from(draft.selected), ['dancer-1']);
  assert.equal(follows.length, 1);
});

test('VIP overview and account hide venue nicknames and offer no nickname editor, including after club switches', async () => {
  const ui = dashboardHarness({ request: async url => state(new URL(url, 'https://example.test').searchParams.get('venueId') || venues[0].id, {
    venues: venues.map((venue, index) => ({ ...venue, nickname: index ? 'Secret second label' : 'Secret first label' })),
  }) });
  await ui.settle();
  assert.match(renderToStaticMarkup(ui.tree()), /Welcome, Jordan/);
  for (const view of ['overview', 'account']) {
    ui.navigate(view); await ui.settle();
    for (const venue of venues) {
      ui.nodes().find(node => node.type === 'select').props.onChange({ target: { value: venue.id } }); await ui.settle();
      const html = renderToStaticMarkup(ui.tree());
      assert.doesNotMatch(html, /Secret first label|Secret second label|nickname|What should this club call you/i);
      assert.equal(ui.nodes().some(node => node.props?.id === 'vip-nickname-input'), false);
    }
  }
  assert.equal(ui.calls.some(call => call.options.method === 'PATCH'), false);
  ui.unmount();
});

test("Upcoming and past visits partition confirmed history and match the overview count", async () => {
  const { client } = database();
  const read = status => service.getVipState(client, guest.id, new URLSearchParams({ view: "requests", status }));
  const overview = await service.getVipState(client, guest.id, new URLSearchParams({ view: "overview" }));
  const upcoming = await read("upcoming"), past = await read("past"), confirmed = await read("confirmed");
  assert.equal(upcoming.requestCount, overview.summary.upcoming);
  assert.equal(upcoming.requests[0].id, overview.summary.nextVisit.id);
  assert.equal(upcoming.requests.length, 1); assert.equal(past.requests.length, 1);
  assert.equal(past.requests[0].id, "2"); assert.equal(confirmed.requests.length, 2);
  assert.ok(overview.summary.pendingVisit.starts_at);
});

test("past and already started pending visits cannot displace a future request",async()=>{
  const extraRequests = [-60000,0].map((offset,i)=>({id:String(5+i),user_id:guest.id,venue_id:venues[0].id,
    status:"pending",starts_at:new Date(Date.now()+offset).toISOString()}));
  const db=database({extraRequests});
  const {summary}=await service.getVipState(db.client,guest.id,new URLSearchParams({view:"overview"}));
  assert.ok(Date.parse(summary.pendingVisit.starts_at)>Date.now());
  assert.equal(summary.pending,62, "The count includes overdue pending requests, matching the Pending list");
  assert.equal(summary.nextVisit.id,"1");
});
