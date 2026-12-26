import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { BROWSER_AUTH_SESSION_KEY, customerNotificationPreferencesHref, rememberVipDashboard, persistBrowserAuthSession, persistRefreshedBrowserAuthSession, clearBrowserAuthSession, readBrowserAuthSession } from '../src/lib/dancr/browser-session.ts';
import { redirectVipFromGuestDashboard } from '../app/dashboard/dashboard-session.ts';
import { vipDestination } from '../src/lib/dancr/vip-dashboard.ts';
import { dashboardHarness, state, guest, venues } from './helpers/vip-dashboard-fixture.mjs';

const venueId = '97000000-0000-4000-8000-000000000020';
const secondVenueId = '97000000-0000-4000-8000-000000000021';
const session = () => ({ accessToken: 'vip-access', refreshToken: 'vip-refresh', account: { id: guest.id, role: 'customer' } });
const home = readFileSync(new URL('../outputs/index.html', import.meta.url), 'utf8');

function withStorage(run) {
  const previous = globalThis.window, storage = new Map();
  globalThis.window = { localStorage: {
    get length() { return storage.size; }, key: index => [...storage.keys()][index],
    getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key),
  }, navigator: {} };
  try { return run(storage); } finally { globalThis.window = previous; }
}

function shell(currentSession) {
  const navigations = [], signIns = [];
  const element = () => ({ hidden: false, textContent: '', classList: { toggle() {} }, setAttribute(key, value) { this[key] = value; }, removeAttribute(key) { delete this[key]; } });
  const context = vm.createContext({ authSession: currentSession, activeDashboardType: currentSession?.account?.role || 'customer',
    document: { getElementById: () => null },
    isCustomerLoggedIn: currentSession?.account?.role === 'customer', isDancerLoggedIn: currentSession?.account?.role === 'dancer', isVenueLoggedIn: currentSession?.account?.role === 'venue',
    dashboardBtn: element(), accountBtn: element(), adminBtn: element(), sessionMenuEnd: element(), guestMenuBtn: element(),
    accountIconMarkup: () => '', renderCustomerQuickActions() {}, closeUtilityMenu() {}, hideAccountTooltip() {},
    openAuthRole: role => signIns.push(role), loadAuthSession: () => readBrowserAuthSession(),
    window: { location: { assign: href => navigations.push(href), reload: () => assert.fail('Same-account VIP navigation must not reload the page') } },
  });
  for (const name of ['vipDashboardHref', 'customerNotificationPreferencesHref', 'updateAccountHeader', 'openUnifiedDashboard', 'openDashboard', 'browserAccountIdentity', 'refreshBrowserAccountView']) {
    const source = home.match(new RegExp(`    function ${name}\\([\\s\\S]*?\\n    }`))?.[0];
    assert.ok(source, name); vm.runInContext(source, context);
  }
  context.visibleAuthAccountIdentity = context.browserAccountIdentity(currentSession);
  return { context, navigations, signIns };
}

test('the public menu has no VIP dashboard shortcut while Login / Join retains VIP sign-in', () => {
  assert.doesNotMatch(home, /vipDashboardLink/);
  assert.match(home, /id="vipSignInLink" href="\/vip">VIP sign in<\/a>/);
  const signedOut = shell(null); signedOut.context.updateAccountHeader();
  assert.equal(signedOut.context.dashboardBtn.hidden, true);
  assert.equal(signedOut.context.guestMenuBtn.hidden, false);
  assert.equal(signedOut.context.accountBtn.innerHTML, 'Login / Join');
});

test('a verified VIP visit survives the main site, token refresh and Back with a VIP dashboard menu', () => withStorage(() => {
  persistBrowserAuthSession(session());
  const oldHome = shell(readBrowserAuthSession()); oldHome.context.updateAccountHeader();
  assert.equal(oldHome.context.dashboardBtn.textContent, 'Guest dashboard');
  assert.equal(oldHome.context.dashboardBtn.hidden, false);
  assert.equal(rememberVipDashboard(guest.id, venueId), true);
  const saved = readBrowserAuthSession();
  assert.equal(saved.account.role, 'customer');
  assert.deepEqual(saved.vipNavigation, { accountId: guest.id, venueId });
  assert.equal(persistRefreshedBrowserAuthSession({ accessToken: 'rotated-access' }, saved), true);
  assert.deepEqual(readBrowserAuthSession().vipNavigation, saved.vipNavigation);
  assert.equal(oldHome.context.refreshBrowserAccountView(), false);
  assert.equal(oldHome.context.dashboardBtn.textContent, 'VIP dashboard');
  assert.equal(oldHome.context.dashboardBtn.hidden, false);
  assert.equal(oldHome.context.accountBtn.title, 'VIP account');
  oldHome.context.openDashboard();
  assert.deepEqual(oldHome.navigations, [`/vip?venueId=${venueId}`]);
  const newHome = shell(readBrowserAuthSession()); newHome.context.openUnifiedDashboard('customer');
  assert.deepEqual(newHome.navigations, [`/vip?venueId=${venueId}`]);
  // Section shortcuts also stay inside the selected VIP club.
  for (const section of ['customer-support', 'customer-support-section']) {
    newHome.context.openUnifiedDashboard('customer', section);
    assert.equal(newHome.navigations.at(-1), `/vip?venueId=${venueId}#vip-support`);
  }
  newHome.context.openUnifiedDashboard('customer', 'customer-account');
  assert.equal(newHome.navigations.at(-1), `/vip?venueId=${venueId}#vip-account`);
  newHome.context.openUnifiedDashboard('customer', 'customer-alerts');
  assert.equal(newHome.navigations.at(-1), `/vip?venueId=${venueId}#vip-notification-preferences`);
  rememberVipDashboard(guest.id, secondVenueId);
  oldHome.context.refreshBrowserAccountView(); oldHome.context.openDashboard();
  assert.equal(oldHome.navigations.at(-1), `/vip?venueId=${secondVenueId}`);
}));

test('Enable notifications on home and standalone profiles keeps VIP context and never exposes invitation tokens', () => {
  const guestPath = '/dashboard/customer#customer-notification-preferences';
  for (const [vipNavigation, expected] of [
    [undefined, guestPath],
    [{ accountId: guest.id, venueId }, `/vip?venueId=${venueId}#vip-notification-preferences`],
    [{ accountId: guest.id, returnTo: '/vip/invite/vip_' + 'a'.repeat(48) }, '/vip#vip-notification-preferences'],
    [{ accountId: 'other', venueId }, guestPath],
    [{ accountId: guest.id, venueId: 'invalid', returnTo: '//invalid.test' }, guestPath],
  ]) {
    const current = { ...session(), vipNavigation };
    assert.equal(shell(current).context.customerNotificationPreferencesHref(), expected);
    assert.equal(customerNotificationPreferencesHref(current), expected);
  }
  assert.match(home, /settings.href = customerNotificationPreferencesHref\(\);\s*settings.textContent = "Enable notifications"/);
  const direct = readFileSync('app/dancers/[slug]/DancerProfileActions.tsx', 'utf8');
  assert.match(direct, /const href = customerNotificationPreferencesHref\(session\)/);
  assert.match(direct, /href=\{state.href\}>Enable notifications/);
  assert.equal(vipDestination('#vip-notification-preferences'), 'account');
});

const workingAlerts = home.slice(home.indexOf('    async function refreshOpenProfileWorkingAlert('),
  home.indexOf('    window.addEventListener("mydancr:push-changed"', home.indexOf('    async function refreshOpenProfileWorkingAlert(')));

function alertElement(type) {
  return { type, setAttribute(key, value) { this[key] = value; }, addEventListener(key, handler) { this[key] = handler; },
    classList: { contains: name => type === 'button' && name === 'shift-alert-follow' } };
}

function alertHint(dataset) {
  return { dataset, isConnected: true, replaceChildren(child) {
    this.firstElementChild = child;
    this.textContent = child.textContent;
    this.link = child.type === 'a' ? child : null;
  } };
}

test('profile shift prompts reuse the sign-in gate and stay inert without a matching follow control', async () => {
  const { context } = shell(null);
  const hint = alertHint({ profileWorkingAlert: 'sample' });
  let prompts = 0, saves = 0;
  const follow = { dataset: { profile: 'sample' }, id: 'followBtn', getAttribute: () => 'false',
    click() { if (context.requireCustomerAccountForProfileAction(this)) saves++; } };
  Object.assign(context, {
    activeTab: 'dancers', findProfile: () => ({ city: 'Las Vegas', name: 'Sample' }),
    profileModal: { querySelector: selector => selector === '#followBtn' ? follow : hint },
    document: { createElement: alertElement }, isFollowingProfile: () => false,
    synchronizeAuthSession() {}, openAccountRequiredPrompt() { prompts++; },
  });
  vm.runInContext(home.match(/    function requireCustomerAccountForProfileAction\([^]*?\n    }/)[0] + workingAlerts, context);
  await context.refreshOpenProfileWorkingAlert();
  const prompt = hint.firstElementChild;
  assert.equal(prompt.type, 'button');
  await context.refreshOpenProfileWorkingAlert();
  assert.equal(hint.firstElementChild, prompt);
  prompt.click({ stopPropagation() {} });
  assert.equal(prompts, 1);
  assert.equal(saves, 0);
  follow.dataset.profile = 'someone-else';
  prompt.click({ stopPropagation() {} });
  assert.equal(prompts, 1);
  const restricted = alertHint({ profileWorkingAlert: 'internal' });
  context.profileModal.querySelector = selector => selector === '#followBtn' ? null : restricted;
  await context.refreshOpenProfileWorkingAlert();
  assert.equal(restricted.firstElementChild, undefined);
});

test('a followed dancer who is not working links to VIP notification preferences on profiles and TV', async () => {
  const current = { ...session(), vipNavigation: { accountId: guest.id, venueId } };
  const { context } = shell(current);
  const hint = alertHint({ profileWorkingAlert: 'sample' });
  const tv = alertHint({ tvWorkingAlert: 'Sample', dancerId: 'outside-directory' });
  Object.assign(context, {
    activeTab: 'tv', results: { dataset: { tvFeed: 'following' }, querySelectorAll: () => [tv] },
    profileModal: { querySelector: selector => selector === '#followBtn' ? { dataset: { profile: 'sample' } } : hint }, findProfile: () => ({ city: 'Las Vegas', name: 'Sample' }),
    synchronizeAuthSession: () => current, isCustomerSession: () => true, isFollowingProfile: () => true,
    document: { createElement: alertElement, querySelector: () => null },
  });
  vm.runInContext(workingAlerts, context);
  await context.refreshOpenProfileWorkingAlert();
  assert.equal(hint.link.textContent, 'Enable notifications');
  assert.equal(hint.link.href, `/vip?venueId=${venueId}#vip-notification-preferences`);
  assert.equal(tv.link.href, hint.link.href);
  assert.equal(tv.link.textContent, hint.link.textContent);
  assert.equal(hint.dataset.shiftAlertFollowing, 'true');
  assert.equal(tv.dataset.shiftAlertFollowing, 'true');
  context.isFollowingProfile = () => false;
  context.results.dataset.tvFeed = 'for-you';
  context.followedDancerIds = new Set();
  await context.refreshOpenProfileWorkingAlert();
  assert.equal(hint.textContent, 'Follow for shift alerts');
  assert.equal(hint.textContent, tv.textContent);
  assert.equal(hint.firstElementChild.type, 'button');
  assert.equal(tv.firstElementChild.type, 'button');
  assert.equal(hint.dataset.shiftAlertFollowing, 'false');
  assert.equal(tv.dataset.shiftAlertFollowing, 'false');
});

test('TV shares a delivery check across cards and ignores a late response after unfollow', async () => {
  const current = session();
  const { context } = shell(current);
  const cards = ['first', 'second'].map(dancerId => alertHint({ tvWorkingAlert: 'Sample', dancerId }));
  let checks = 0;
  let finish;
  const delivery = new Promise(resolve => { finish = resolve; });
  Object.assign(context, {
    activeTab: 'tv', results: { dataset: {}, querySelectorAll: () => cards },
    profileModal: null, followedDancerIds: new Set(['first', 'second']),
    synchronizeAuthSession: () => current, isCustomerSession: () => true,
    document: { createElement: alertElement, querySelector: () => ({ dataset: { deviceModule: 'device' } }) },
    getAuthenticatedJson: async () => { checks++; return { profile: {} }; },
    loadDevice: async () => ({ customerWorkingNowAlertsEnabled: () => delivery }),
  });
  vm.runInContext(workingAlerts.replace('import(moduleUrl)', 'loadDevice(moduleUrl)'), context);
  await context.refreshOpenProfileWorkingAlert();
  assert.equal(cards[0].link.href, '/dashboard/customer#customer-notification-preferences');
  context.followedDancerIds.delete('first');
  await context.refreshOpenProfileWorkingAlert();
  finish(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(checks, 1);
  assert.equal(cards[0].textContent, 'Follow for shift alerts');
  assert.equal(cards[1].textContent, 'You’ll be notified when Sample is working.');
});

test('direct Guest URLs return VIPs to their lounge and preserve pending email completion', () => withStorage(() => {
  const navigations = [];
  const location = window.location = { pathname: '/dashboard/customer', search: '', hash: '', replace: path => navigations.push(path) };
  const markers = new Map();
  window.sessionStorage = { getItem: key => markers.get(key), setItem: (key, value) => markers.set(key, value) };
  assert.equal(redirectVipFromGuestDashboard(), false);
  persistBrowserAuthSession(session());
  assert.equal(redirectVipFromGuestDashboard(), false);
  assert.deepEqual(navigations, []);
  rememberVipDashboard(guest.id, venueId);
  const base = `/vip?venueId=${venueId}`;
  for (const [hash, target] of [['', base], ['#customer-support', base + '#vip-support'],
    ['#customer-support-section', base + '#vip-support'], ['#customer-account', base + '#vip-account'],
    ['#customer-alerts', base + '#vip-notification-preferences'], ['#customer-notification-preferences', base + '#vip-notification-preferences']]) {
    location.hash = hash;
    assert.equal(redirectVipFromGuestDashboard(), true);
    assert.equal(navigations.at(-1), target);
  }
  location.search = '?alert=' + secondVenueId;
  location.hash = '#customer-alerts';
  const selected = {id:'valid',accountId:guest.id,to:location.pathname+location.search+location.hash};
  markers.set('mydancr:email-arrival', JSON.stringify(selected));
  assert.equal(redirectVipFromGuestDashboard(), true);
  assert.equal(navigations.at(-1), base + '&alert=' + secondVenueId + '#vip-updates');
  assert.equal(JSON.parse(markers.get('mydancr:email-arrival')).to, navigations.at(-1));
  location.search = '?alert=example';
  location.hash = '#customer-alerts';
  const arrival = { id: 'pending', accountId: guest.id, to: location.pathname + location.search + location.hash };
  markers.set('mydancr:email-arrival', JSON.stringify(arrival));
  assert.equal(redirectVipFromGuestDashboard(), true);
  assert.equal(navigations.at(-1), base);
  assert.deepEqual(JSON.parse(markers.get('mydancr:email-arrival')), { ...arrival, to: base });
}));

test('confirmation and password sign-in keep the menu on VIP before the dashboard has loaded', () => withStorage(() => {
  for (const returnTo of ['/vip', '/vip/invite/vip_' + 'a'.repeat(48)]) {
    persistBrowserAuthSession(session());
    const page = shell(readBrowserAuthSession()); page.context.updateAccountHeader();
    assert.equal(page.context.dashboardBtn.textContent, 'Guest dashboard');
    persistBrowserAuthSession({ ...session(), vipNavigation: { accountId: guest.id, returnTo } });
    const saved = readBrowserAuthSession();
    persistRefreshedBrowserAuthSession({ accessToken: 'refreshed-vip' }, saved);
    page.context.refreshBrowserAccountView(); page.context.openDashboard();
    assert.equal(page.context.dashboardBtn.textContent, 'VIP dashboard');
    assert.equal(page.context.accountBtn.title, 'VIP account');
    assert.equal(page.navigations.at(-1), returnTo);
    const reloaded = shell(readBrowserAuthSession()); reloaded.context.openUnifiedDashboard('customer');
    assert.equal(reloaded.navigations.at(-1), returnTo);
    rememberVipDashboard(guest.id, venueId); page.context.refreshBrowserAccountView(); page.context.openDashboard();
    assert.equal(page.navigations.at(-1), `/vip?venueId=${venueId}`);
    assert.deepEqual(readBrowserAuthSession().vipNavigation, { accountId: guest.id, venueId });
  }
}));

test('pending VIP destinations cannot redirect outside VIP or follow another account', () => {
  for (const returnTo of ['//evil.test', '/vip/../admin', '/vip?redirect=//evil.test', '/vip/invite/private', '/dashboard/customer', null, {}]) {
    const page = shell({ ...session(), vipNavigation: { accountId: guest.id, returnTo } });
    assert.equal(page.context.vipDashboardHref(), '');
  }
  for (const account of [{ id: 'other-account', role: 'customer' }, { id: guest.id, role: 'venue' }, { id: guest.id, role: 'dancer' }]) {
    const page = shell({ ...session(), account, vipNavigation: { accountId: guest.id, returnTo: '/vip' } });
    assert.equal(page.context.vipDashboardHref(), '');
  }
});

test('revocation, logout, other accounts and other roles cannot reuse a VIP navigation preference', () => withStorage(() => {
  persistBrowserAuthSession(session()); rememberVipDashboard(guest.id, venueId);
  const home = shell(readBrowserAuthSession());
  rememberVipDashboard(guest.id, ''); home.context.refreshBrowserAccountView(); home.context.openDashboard();
  assert.equal(home.context.dashboardBtn.textContent, 'Guest dashboard'); assert.equal(home.navigations.at(-1), '/dashboard/customer');
  rememberVipDashboard(guest.id, venueId); clearBrowserAuthSession();
  assert.equal(readBrowserAuthSession(), null); assert.equal(rememberVipDashboard(guest.id, venueId), false);
  const signedOut = shell(null); signedOut.context.updateAccountHeader(); signedOut.context.openUnifiedDashboard('customer');
  assert.equal(signedOut.context.dashboardBtn.hidden, true);
  assert.equal(signedOut.context.accountBtn.innerHTML, 'Login / Join');
  assert.deepEqual(signedOut.signIns, ['customer']); assert.deepEqual(signedOut.navigations, []);
  for (const role of ['customer', 'dancer', 'venue']) {
    const current = { ...session(), account: { id: 'another-account', role }, vipNavigation: { accountId: guest.id, venueId } };
    persistBrowserAuthSession(current); assert.equal(rememberVipDashboard(guest.id, venueId), false);
    const page = shell(readBrowserAuthSession()); page.context.updateAccountHeader(); page.context.openUnifiedDashboard(role);
    assert.equal(page.context.dashboardBtn.hidden, false);
    assert.equal(page.context.dashboardBtn.textContent, `${role === 'customer' ? 'Guest' : role === 'dancer' ? 'Dancer' : 'Club'} dashboard`);
    assert.equal(page.navigations.at(-1), `/dashboard/${role}`);
    if (role !== 'customer') assert.equal(rememberVipDashboard('another-account', venueId), false);
  }
}));

test('navigation hints reject malformed venues and cannot overwrite a newer account', () => withStorage(storage => {
  persistBrowserAuthSession(session());
  for (const value of ['//evil.test', '/dashboard/venue', `${venueId}#elsewhere`, null, {}, 3]) {
    assert.equal(rememberVipDashboard(guest.id, value), false);
    const page = shell({ ...session(), vipNavigation: { accountId: guest.id, venueId: value } });
    assert.equal(page.context.vipDashboardHref(), '');
  }
  const newer = { ...session(), account: { id: 'new-account', role: 'customer' } };
  let reads = 0;
  window.localStorage.getItem = key => {
    if (key === BROWSER_AUTH_SESSION_KEY && ++reads === 2) storage.set(key, JSON.stringify(newer));
    return storage.get(key) ?? null;
  };
  assert.equal(rememberVipDashboard(guest.id, venueId), false);
  assert.deepEqual(JSON.parse(storage.get(BROWSER_AUTH_SESSION_KEY)), newer);
  window.localStorage.getItem = () => { throw Error('Storage unavailable'); };
  assert.equal(rememberVipDashboard(guest.id, venueId), false);
}));

test('the VIP dashboard remembers only verified venues and clears revoked access without losing transient returns', async () => {
  let result = state(), failure;
  const ui = dashboardHarness({ request: async () => { if (failure) throw failure; return result; } });
  assert.equal(ui.vipNavigation.length, 0); await ui.settle();
  assert.deepEqual(ui.vipNavigation.at(-1), { accountId: guest.id, venueId: venues[0].id });
  failure = new Error('Temporary outage'); ui.navigate('requests'); await ui.settle();
  assert.equal(ui.vipNavigation.length, 1);
  failure = Object.assign(new Error('Access revoked'), { status: 403 }); ui.navigate('account'); await ui.settle();
  assert.deepEqual(ui.vipNavigation.at(-1), { accountId: guest.id, venueId: '' });
  failure = null; result = state('', { venues: [] }); ui.navigate('overview'); await ui.settle();
  assert.deepEqual(ui.vipNavigation.at(-1), { accountId: guest.id, venueId: '' }); ui.unmount();
});

test('a delayed VIP read from a previous account cannot set the main-site destination', async () => {
  let resolve;
  const ui = dashboardHarness({ request: () => new Promise(done => { resolve = done; }) });
  ui.session({ id: 'different-account', role: 'customer' }); resolve(state()); await ui.settle();
  assert.equal(ui.vipNavigation.length, 0); ui.unmount();
});
