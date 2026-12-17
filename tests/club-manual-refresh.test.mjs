import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/live-shell/app/26-sync-discovery-city-scope.js', import.meta.url), 'utf8');
const refreshInterval = Number(readFileSync(new URL('../src/live-shell/app/01-user-agent.js', import.meta.url), 'utf8').match(/const HOME_DISCOVERY_REFRESH_MS = (\d+);/)[1]);
function extract(text, name) {
  const start = text.search(new RegExp(`    (?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return text.slice(start, text.indexOf('\n    }', start) + 6);
}
function fixture(load = async () => true) {
  const requests = [], notices = [], buttons = [{
    disabled: false, innerHTML: '<svg></svg>', attributes: {},
    set textContent(value) { throw new Error('Refresh must preserve its icon: ' + value); },
    setAttribute(name, value) { this.attributes[name] = value; },
  }];
  const listeners = { document: {}, window: {} };
  let timer, timerInterval;
  const context = vm.createContext({
    internalProfileFrameId: null, activeTab: 'venues', selectedVenueName: 'rhino-id', citySelect: { value: 'Las Vegas' }, discoveryRefreshPending: false,
    HOME_DISCOVERY_REFRESH_MS: refreshInterval,
    selectedHomeTvVenueFilter: () => null, renderHomeTvLaunch() {},
    liveDiscoveryIsLoading: () => false, liveMarketRefreshes: new Set(),
    loadLiveDiscovery: (city, options) => { requests.push({ city, ...options }); return load(); },
    showToast: text => notices.push(text),
    document: { visibilityState: 'visible', querySelectorAll: () => buttons,
      addEventListener: (name, handler) => { listeners.document[name] = handler; } },
    window: { requestAnimationFrame: handler => { handler(); }, setInterval: (handler, interval) => { timer = handler; timerInterval = interval; },
      addEventListener: (name, handler) => { listeners.window[name] = handler; } },
    refreshBrowserAccountView: () => false, renderCustomerQuickActions() {},
    validateStoredAuthSession: async () => {},
    consumePublicDiscoveryRefreshRequest() {}, syncDeviceSavedDealPasses() {}, isCustomerSession: () => false,
  });
  for (const name of ['discoveryRefreshButtonMarkup', 'syncDiscoveryRefreshButtons', 'refreshDiscoveryManually', 'refreshVisibleHomeDiscovery', 'refreshRestoredPublicGrid']) {
    vm.runInContext(extract(source, name), context);
  }
  const eventsStart = source.indexOf('    window.setInterval(() => { void refreshVisibleHomeDiscovery(');
  vm.runInContext(source.slice(eventsStart, source.indexOf('    if (!internalProfileFrameId && isCustomerSession()) loadLiveCustomerDashboardData();', eventsStart)), context);
  return { context, requests, notices, buttons, listeners, timerInterval, tick: () => timer() };
}

test('visible dancer and club grids refresh every 30 seconds and on return to the page', () => {
  for (const tab of ['dancers', 'venues']) {
    const { context, requests, listeners, timerInterval, tick } = fixture();
    context.activeTab = tab;
    context.selectedVenueName = null;
    assert.equal(timerInterval, 30000);
    tick();
    assert.deepEqual(requests, [{ city: 'Las Vegas', force: true, cacheBust: false, background: true }]);
    listeners.document.visibilitychange();
    listeners.window.focus();
    listeners.window.pageshow({ persisted: true });
    assert.equal(requests.length, 4);
    context.document.visibilityState = 'hidden';
    tick();
    assert.equal(requests.length, 4, 'Hidden pages do not poll');
    context.document.visibilityState = 'visible';
    context.internalProfileFrameId = 'internal-viewer';
    tick();
    assert.equal(requests.length, 4, 'Internal profiles do not poll the public grid');
  }
});

test('open club rosters refresh every 30 seconds and on return while retaining the selected club', () => {
  const { context, requests, notices, listeners, timerInterval, tick } = fixture();
  context.selectedVenueName = 'rhino-id';
  assert.equal(timerInterval, 30000);
  tick();
  assert.deepEqual(requests, [{ city: 'Las Vegas', force: true, cacheBust: false, background: true }]);
  listeners.document.visibilitychange();
  listeners.window.focus();
  listeners.window.pageshow({ persisted: true });
  assert.equal(requests.length, 4);
  assert.ok(requests.slice(1).every(request => request.cacheBust && request.background));
  assert.equal(context.selectedVenueName, 'rhino-id');
  assert.equal(context.activeTab, 'venues');
  assert.deepEqual(notices, [], 'Automatic refresh does not interrupt browsing with a toast');
  context.document.visibilityState = 'hidden';
  tick();
  assert.equal(requests.length, 4, 'Hidden club pages do not poll');
});

test('Refresh bypasses cached data, disables the roster control, and prevents duplicate requests', async () => {
  let finish;
  const { context, requests, notices, buttons } = fixture(() => new Promise(resolve => { finish = resolve; }));
  const pending = context.refreshDiscoveryManually();
  await context.refreshDiscoveryManually();
  assert.deepEqual(requests, [{ city: 'Las Vegas', force: true, cacheBust: true, background: true }]);
  assert.ok(buttons.every(button => button.disabled && button.attributes['aria-busy'] === 'true'));
  assert.match(context.discoveryRefreshButtonMarkup(), /disabled/);
  finish(true);
  await pending;
  assert.ok(buttons.every(button => !button.disabled && button.innerHTML === '<svg></svg>'));
  assert.deepEqual(notices, ['Lineup refreshed']);
});

test('failed refreshes offer a retry and never announce success', async () => {
  for (const load of [async () => false, async () => undefined, async () => { throw new Error('offline'); }]) {
    const { context, notices, buttons } = fixture(load);
    await context.refreshDiscoveryManually();
    assert.deepEqual(notices, ['Couldn’t refresh lineup. Try again.']);
    assert.ok(buttons.every(button => !button.disabled));
    assert.equal(context.discoveryRefreshPending, false);
  }
});

test('visibility restoration only releases rows confirmed by a completed refresh of the same grid', async () => {
  for (const changed of ['none', 'city', 'filter', 'failed']) {
    const deferred = Promise.withResolvers();
    const { context } = fixture(() => deferred.promise);
    context.activeTab = 'dancers';
    let scope = 'now';
    context.discoveryRequestScope = () => ({ key: scope });
    context.discoveryMarket = () => ({ pagination: { dancers: [{ id: 'fresh' }] } });
    const request = context.refreshRestoredPublicGrid();
    if (changed === 'city') context.citySelect.value = 'Miami';
    if (changed === 'filter') scope = 'not_now';
    deferred.resolve(changed !== 'failed');
    const result = await request;
    if (changed === 'none') assert.deepEqual(Array.from(result), ['fresh']);
    else assert.equal(result, false);
  }
});

test('a click during the initial club load does not start a competing request', async () => {
  const { context, requests, notices } = fixture();
  context.liveMarketRefreshes.add('Las Vegas');
  await context.refreshDiscoveryManually();
  assert.equal(requests.length, 0);
  assert.deepEqual(notices, ['Loading clubs…']);
});

test('club pages only offer a lineup refresh when the working roster needs a retry', () => {
  const venueSource = readFileSync(new URL('../src/live-shell/app/11-post-verified-shift.js', import.meta.url), 'utf8');
  const { context } = fixture();
  Object.assign(context, {
    venueDetails: venue => ({ ...venue, city: 'Las Vegas' }), venueOperatingStatus: () => ({}),
    venueVisualAttrs: () => ({ attrs: { className: '', style: '' }, source: 'fixture' }),
    venueLogoMarkup: () => '<img alt="Club logo">', venueInitials: () => 'SR', venueDancers: () => [],
    venueLineupMarkup: () => '',
    venueRosterState: () => ({ count: 0, message: '' }),
    discoveryMarket: () => ({}), discoveryPaginationMarkup: () => '',
    isFollowingVenue: () => false, escapeOptionValue: String, escapeHtml: String,
    actionIconMarkup: () => '', recordVenuePageEvent() {}, venueOfferStatusMarkup: () => '',
    venueOfferMarkup: () => '', venueDirectionsMarkup: () => '', actionButtonLabel: () => '',
  });
  vm.runInContext(extract(venueSource, 'venueDetailPage'), context);
  const markup = context.venueDetailPage({ id: 'rhino', name: 'Spearmint Rhino', slug: 'talk-of-the-town' });
  assert.match(markup, /Working Now · 0/);
  assert.doesNotMatch(markup, /data-discovery-refresh/);
  context.venueRosterState = () => ({ count: 0, retry: true });
  assert.match(context.venueDetailPage({ name: 'Club' }), /data-discovery-refresh[^>]*aria-label="Refresh lineup"/);
  context.discoveryRefreshPending = true;
  assert.match(context.venueDetailPage({ name: 'Club' }), /data-discovery-refresh[^>]*aria-busy="true" disabled><svg/);
});

test('club rosters survive a renamed club without admitting dancers from another club with the same name', () => {
  const venueSource = readFileSync(new URL('../src/live-shell/app/11-post-verified-shift.js', import.meta.url), 'utf8');
  const context = vm.createContext({
    citySelect: { value: 'Las Vegas' },
    discoveryMarket: () => ({ venues: [{ id: 'rhino', name: 'Spearmint Rhino' }], dancers: [
      { id: 'star', venueId: 'rhino', venue: 'Spearmint Rhino Las Vegas' },
      { id: 'another-club', venueId: 'other', venue: 'Spearmint Rhino' },
      { id: 'hidden', venueId: 'rhino', venue: 'Spearmint Rhino', approved: false },
      { id: 'legacy', venue: 'Spearmint Rhino' },
    ] }),
    isApprovedPublicProfile: row => row.approved !== false, withTrendingRank: row => row,
  });
  vm.runInContext(extract(venueSource, 'venueDancers'), context);
  assert.deepEqual(Array.from(context.venueDancers('Las Vegas', 'Spearmint Rhino'), row => row.id), ['star', 'legacy']);
});

test('opening a club requests its data immediately after leaving another dancer filter', () => {
  const navigation = readFileSync(new URL('../src/live-shell/app/22-create-home-tv-landing-preloader.js', import.meta.url), 'utf8');
  const requests = [];
  const context = vm.createContext({
    URL, selectedVenueName: null, activeTab: 'dancers', dancerDirectoryFilter: 'not_now',
    citySelect: { value: 'Las Vegas' },
    resolveVenueByName: () => ({ id: 'rhino', slug: 'talk-of-the-town', name: 'Spearmint Rhino' }),
    window: { scrollY: 0, location: { href: 'https://mydancr.com/?view=not_now' }, history: { replaceState() {} } },
    document: { title: 'MyDancr', querySelectorAll: () => [] }, homeBottomTv: null,
    discoveryPosition: () => ({}), captureProfileReturnContext: () => null, deactivateHomeDiscoveryFeed() {},
    render() {}, syncOverlayScrollLock() {}, focusVenueProfileStart() {},
    loadLiveDiscovery: city => { requests.push({ city, tab: context.activeTab, club: context.selectedVenueName }); },
  });
  vm.runInContext(extract(navigation, 'openVenueFromName'), context);
  context.openVenueFromName('rhino');
  assert.deepEqual(requests, [{ city: 'Las Vegas', tab: 'venues', club: 'rhino' }]);
});


test('the three homepages only use background refresh, even on a stale manual click', async () => {
  const shell = readFileSync(new URL('../src/live-shell/shell.html', import.meta.url), 'utf8');
  assert.doesNotMatch(shell, /data-discovery-refresh|id="discoveryRefresh"/);
  for (const tab of ['dancers', 'tv', 'venues']) {
    const { context, requests, notices, tick } = fixture();
    const counts = [];
    context.selectedVenueName = null;
    context.activeTab = tab;
    context.renderHomeTvLaunch = (city, venue, refresh) => counts.push({ city, venue, refresh });
    await context.refreshDiscoveryManually();
    assert.deepEqual(requests, []);
    tick();
    assert.deepEqual(counts, [{ city: 'Las Vegas', venue: null, refresh: true }]);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].background, true);
    assert.deepEqual(notices, []);
  }
});

test('switching city or tab while refreshing does not announce stale results in the new view', async () => {
  for (const change of [context => { context.citySelect.value = 'Miami'; }, context => { context.activeTab = 'dancers'; }, context => { context.selectedVenueName = 'other'; }]) {
    let finish;
    const { context, notices } = fixture(() => new Promise(resolve => { finish = resolve; }));
    const pending = context.refreshDiscoveryManually();
    change(context);
    finish(true);
    await pending;
    assert.deepEqual(notices, []);
    assert.equal(context.discoveryRefreshPending, false);
  }
});
