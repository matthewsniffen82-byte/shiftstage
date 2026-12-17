import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../src/live-shell/app/internal-profile-bridge.js', import.meta.url), 'utf8');
const modalSource = readFileSync(new URL('../src/live-shell/app/13-open-profile-modal.js', import.meta.url), 'utf8');
const modalIdentity = modalSource.slice(modalSource.indexOf('    function openProfileModal('), modalSource.indexOf('      profileModal.removeAttribute(')) + '\n}';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('Internal portraits resolve homepage card sizing in the host viewport, not the taller iframe', () => {
  const sizing = source.match(/    function syncInternalProfileCardSize\([^]*?\n    \}/)?.[0];
  assert.ok(sizing);
  let sharedSize = 'clamp(520px, calc(100svh - 64px), 1040px)';
  let hostHeight = 620;
  let removed = 0;
  const sizes = [], probes = [];
  const modal = { style: { setProperty: (name, value) => sizes.push([name, value]) } };
  const host = {
    createElement: () => ({ style: {}, setAttribute() {}, getBoundingClientRect: () => ({ height: hostHeight }), remove: () => removed++ }),
    body: { appendChild: probe => probes.push(probe) },
  };
  const context = {
    internalProfileFrameId: 'viewer', window: { parent: { document: host } },
    document: { documentElement: {}, getElementById: () => modal },
    getComputedStyle: () => ({ getPropertyValue: name => { assert.equal(name, '--dancr-scroll-card-height'); return sharedSize; } }),
  };
  vm.runInNewContext(sizing, context);
  context.syncInternalProfileCardSize();
  assert.equal(probes[0].style.height, sharedSize, 'reuse the homepage formula without inventing an Internal size');
  assert.deepEqual(sizes.at(-1), ['--dancr-scroll-card-height', '620px']);
  assert.equal(removed, 1, 'measurement leaves no element in the roster');

  // Rotation or a desktop breakpoint picks up the current shared formula.
  sharedSize = 'clamp(560px, calc(100svh - 80px), 920px)';
  hostHeight = 580;
  context.syncInternalProfileCardSize();
  assert.equal(probes[1].style.height, sharedSize);
  assert.deepEqual(sizes.at(-1), ['--dancr-scroll-card-height', '580px']);
  hostHeight = 0;
  context.syncInternalProfileCardSize();
  assert.equal(sizes.length, 2, 'an unavailable measurement cannot collapse the portrait');
  assert.equal(removed, 3);
  context.internalProfileFrameId = '';
  context.syncInternalProfileCardSize();
  assert.equal(probes.length, 3, 'the ordinary homepage and its media viewers keep their own sizing');
  assert.match(source, /window\.addEventListener\("resize", syncInternalProfileCardSize\)/);
});

test('Internal profiles omit Follow and Share without an empty action row; public profiles retain them', () => {
  const source = readFileSync(new URL('../src/live-shell/app/12-sync-profile-photo-viewer-window.js', import.meta.url), 'utf8');
  const actions = source.match(/    function liveProfileModalActionsMarkup\([^]*?\n    \}/)?.[0];
  assert.ok(actions);
  const context = {
    selectedCity: () => 'Las Vegas', isFollowingProfile: () => false, isWorkingTonight: () => true,
    escapeOptionValue: value => value, escapeHtml: value => value,
    profileActionButtonMarkup: (_icon, label) => label,
  };
  vm.runInNewContext(actions, context);
  for (const internalGuestProfile of [true, false]) {
    assert.equal(context.liveProfileModalActionsMarkup({ name: 'Aria', internalRoster: true, internalGuestProfile }), '');
  }
  const publicActions = context.liveProfileModalActionsMarkup({ name: 'Aria', scheduled: true });
  assert.match(publicActions, /id="followBtn"/);
  assert.match(publicActions, /data-profile-share-menu="Aria"/);
});

test('Internal initializes its viewer without loading the public directory',()=>{
  const startup=readFileSync(new URL('../src/live-shell/app/26-sync-discovery-city-scope.js',import.meta.url),'utf8');
  const branch=startup.slice(startup.lastIndexOf('    if (internalProfileFrameId) {'));
  let ready=0;
  vm.runInNewContext(branch,{internalProfileFrameId:id(1),initializeInternalProfileFrame:()=>ready++});
  assert.equal(ready,1);
  const initial=startup.slice(startup.indexOf('    const initialDiscoveryRequest ='),startup.indexOf('    const initialVenuePreviewRequest ='));
  vm.runInNewContext(initial,{internalProfileFrameId:'viewer',Promise,loadLiveDiscovery:()=>assert.fail('No city-wide discovery in a profile frame')});
  const refresh=startup.slice(startup.indexOf('    async function refreshVisibleHomeDiscovery('),startup.indexOf('    window.setInterval(',startup.indexOf('    async function refreshVisibleHomeDiscovery(')));
  vm.runInNewContext(refresh+';refreshVisibleHomeDiscovery();',{window:{},internalProfileFrameId:'viewer',loadLiveDiscovery:()=>assert.fail('No background public directory refresh')});
});
const profile = {
  id: id(1), slug: 'synthetic-dancer', stage_name: 'Synthetic dancer', city: 'Las Vegas', venueName: 'Synthetic club',
  workingUntil: new Date(Date.now() + 3600000).toISOString(), avatarRevision: 'revision',
  requestsTonight: 2, requestStatus: null,
  photos: [{ id: id(2), is_primary: true, like_count: 7 }, { id: id(3), is_pinned: true, like_count: 4 }],
  videos: [{ id: id(4), caption: 'Synthetic clip', duration_seconds: 12, like_count: 3, has_poster: true }],
  socialLinks: [{ platform: 'instagram', url: 'https://instagram.com/synthetic' }],
};
function fixture({ external = true, staff = false, mediaFailure = false, generic = false, mediaGate = null, publicPayload = null } = {}) {
  const parent = { postMessage: (...args) => messages.push(args) }, messages = [], opens = [], fetches = [];
  const publicProfile = { id: id(1), name: 'Synthetic dancer', followerCount: 9, goingCount: 2, activeDeal: { id: 'deal' }, mainPhotoUrl: 'public-image', metricsUnavailable: false };
  const market = { dancers: external ? [publicProfile] : [] };
  const markets = { "Las Vegas": market };
  const context = {
    window: { parent, location: { search: '?internal_profile=' + (generic ? 'viewer' : id(1)), origin: 'https://example.invalid' }, addEventListener() {}, requestAnimationFrame: callback => queueMicrotask(callback), setTimeout, clearTimeout },
    document: { body: { dataset: {}, style: { values: {}, setProperty(k,v) { this.values[k]=v; }, removeProperty(k) { delete this.values[k]; } } }, documentElement: { classList: { add() {} } }, getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, createElement() { return {}; } },
    URLSearchParams, URL: class extends URL { static createObjectURL() { return 'blob:protected-media'; } static revokeObjectURL() {} }, AbortSignal, AbortController,
    setProfileFollowed() {}, enableProfileNotifications() {}, disableProfileNotifications() {}, goingTonightSavedByProfile: {},
    mapLiveDancer: (item, working) => ({ ...item, name: item.stageName, status: item.verified ? "Verified" : "Pending", scheduled: working, mainPhotoUrl: item.primaryPhotoUrl }),
    isWorkingTonight: item => item.locationStatus === "club_confirmed" && Date.parse(item.locationVerificationExpiresAt) > Date.now(),
    authSession: staff ? { accessToken: 'test-venue-session' } : null,
    fetch: async (url, options) => { fetches.push({ url, options }); if (mediaGate) await mediaGate(url); if (mediaFailure) throw new Error("Temporary media outage"); return { ok: true, blob: async () => ({}), json: async () => publicPayload }; },
    markets, discoveryMarket: city => markets[city], selectedCity: () => 'Las Vegas', isApprovedPublicProfile: () => true,
    loadPanelStyles: async () => {},
    modalGallery: { parentElement: { querySelector: () => null }, dataset: {}, profileVisiblePhotoCount: 1 }, modalMediaPhotoCount: {}, modalMediaTvCount: {}, PROFILE_MEDIA_PAGE_SIZE: 12,
    safeCssUrl: value => value, avatarPhotoPosition: (x, y) => `${x}% ${y}%`,
    profilePhotoGalleryItems: profile => profile.submittedPhotos, renderProfileMediaLibrary() {}, syncProfileMediaTabCounts() {}, observeProfileMediaSentinel() {},
    loadProfileMyDancrTv() {}, recordProfileOpen() {}, setModalPhoto() {}, setProfileMainPhoto() {}, portraitClass: ()=>'portrait',
    closeProfileModal: () => context.bridge.closeInternalProfileFrame(),
    citySelect: { value: 'Las Vegas', options: [{ value: 'Las Vegas' }], append(option) { this.options.push(option); } }, openProfileModal: value => opens.push(value), showToast() {}, escapeHtml: value => String(value).replaceAll('<','&lt;').replaceAll('>','&gt;'),
  };
  vm.runInNewContext(source + '\nthis.bridge={initializeInternalProfileFrame,requestVipProfile,profileInitialPhotoUrl,openPublicProfileMessage,openInternalProfileMessage,closeInternalProfileFrame,startInternalProfileAuth,internalProfileMatches,sendInternalTableRequest,internalProfileRequestActionsMarkup,sendVipProfileRequest,vipProfileRequestActionsMarkup,profile:()=>internalRosterProfile};', context);
  const event = (overrides = {}) => ({ origin: 'https://example.invalid', source: parent, data: { type: 'mydancr:internal-profile-open', profile, token: staff ? '' : id(9), request: staff ? undefined : { tableLabel: 'Table 1', busy: false, message: '' } }, ...overrides });
  return { context, body: context.document.body, bridge: context.bridge, event, opens, messages, fetches, market, publicProfile, recover: () => { mediaFailure = false; } };
}

for (const staff of [false, true]) test(`${staff ? 'club' : 'public'} cards stay display-only until the scoped read fills the same modal`, async () => {
  let receive, release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff, mediaGate: () => gate,
    publicPayload: { ok: true, profile: { id: profile.id, slug: profile.slug, stageName: 'Confirmed', verified: true, city: 'Las Vegas' } } });
  const paints = [], controls = {}, empty = { style: {} };
  const counts = [{ textContent: '—', style: {} }, { textContent: '0', style: {} }];
  Object.assign(f.context, {
    loadShellStyles: async () => {}, canWarmAdjacentVideo: () => false,
    modalMediaEmpty: {}, modalCity: { style: {} }, modalProfileAvatar: { style: { setProperty() {} } },
    openProfileModal: (id, options) => paints.push({ id, options }),
  });
  f.context.document.addEventListener = () => {};
  f.context.document.querySelectorAll = selector => selector.includes('#modalImage') ? [controls]
    : selector.includes('.profile-activity-metrics dd') ? counts : [];
  f.context.document.querySelector = selector => selector.includes('profile-featured-empty') ? empty : null;
  f.context.window.addEventListener = (type, handler) => { if (type === 'message') receive = handler; };
  f.bridge.initializeInternalProfileFrame();
  const card = { stageName: 'Aria', venueName: 'Club', city: 'Las Vegas', workingNow: true,
    rosterStatus: 'Affiliated', avatarPosition: '32% 17%', avatarUrl: 'https://example.invalid/avatar',
    avatarSrcSet: 'https://example.invalid/avatar-96 96w' };
  const data = { profileId: profile.id, initialPhotoUrl: 'https://example.invalid/card',
    ...(staff ? { type: 'mydancr:dashboard-profile-card', card }
      : { type: 'mydancr:public-profile-open', slug: profile.slug, dashboardCard: card }) };
  receive(f.event({ data, source: {} }));
  receive(f.event({ data, origin: 'https://foreign.invalid' }));
  assert.equal(paints.length, 0);
  receive(f.event({ data }));
  assert.equal(paints.length, 1);
  const pending = paints[0].options.dashboardCard;
  assert.equal(pending.name, 'Aria');
  assert.equal(pending.mainPhotoUrl, data.initialPhotoUrl);
  assert.equal(pending.avatarPhotoUrl, card.avatarUrl);
  assert.deepEqual([pending.avatarPhotoFocalX, pending.avatarPhotoFocalY], [32, 17]);
  assert.equal(pending.avatarPhotoSrcSet, staff ? '' : card.avatarSrcSet);
  assert.equal(pending.rosterStatus, staff ? 'Affiliated' : undefined);
  assert.deepEqual(counts.map(node => node.style.visibility), ['hidden', ''], 'reserve unknown values and keep a real zero');
  assert.equal(controls.inert, true);
  for (const count of [f.context.modalMediaPhotoCount, f.context.modalMediaTvCount]) {
    assert.equal(count.hidden, false);
    assert.equal(count.textContent, '…');
  }
  assert.equal(empty.style.visibility, 'hidden');
  assert.equal(f.bridge.profile(), null);
  assert.ok(!f.messages.some(([event]) => event.type === 'mydancr:internal-profile-shown'), 'the preview stays offscreen');
  if (staff) receive(f.event());
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.bridge.profile()?.id, profile.id);
  assert.equal(controls.inert, false);
  assert.equal(empty.style.visibility, '');
  assert.equal(paints.length, 2);
  assert.equal(paints[1].options.fillCard, true);
  assert.deepEqual(counts.map(node => node.style.visibility), ['', '']);
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
});

for (const focal of [null, [22, 8]]) test(`the profile circle uses ${focal ? 'saved avatar framing' : 'the centered default'} without reopening`, async () => {
  const f = fixture();
  const initials = { textContent: 'SD' }, classes = new Set();
  const avatar = { classList: { add: name => classes.add(name) }, style: { setProperty(name, value) { this[name] = value; } }, querySelector: () => initials };
  f.context.document.getElementById = id => id === 'modalProfileAvatar' ? avatar : null;
  f.context.safeCssUrl = value => value;
  const event = f.event();
  if (focal) event.data.profile = { ...profile, avatarPhotoFocalX: focal[0], avatarPhotoFocalY: focal[1] };
  await f.bridge.openInternalProfileMessage(event);
  assert.ok(classes.has('has-photo'));
  assert.match(avatar.style.backgroundImage, /\/api\/internal\/avatar\//);
  assert.equal(avatar.style['--custom-photo-position'], focal ? '22% 8%' : '50% 50%');
  assert.equal(initials.textContent, '');
  assert.equal(f.opens.length, 1);
});

test('the staff Dancer label uses its own club color and clears it between profiles', async () => {
  const f = fixture({ staff: true });
  let matrix;
  f.context.document.getElementById = id => id === 'internal-profile-label-color' ? {
    setAttribute(name, value) { if (name === 'values') matrix = value.trim().split(/\s+/).map(Number); },
  } : null;
  const open = labelAccent => f.bridge.openInternalProfileMessage(f.event({
    data: { ...f.event().data, profile: { ...profile, labelAccent } },
  }));
  await open('#c99842');
  assert.equal(f.body.dataset.internalProfileLabel, 'true');
  assert.equal(f.body.style.values['--profile-label-accent'], '#c99842');
  assert.equal(Buffer.from([4, 9, 14].map(i => Math.round(matrix[i] * 255))).toString('hex'), 'c99842');
  assert.equal(f.body.style.values['--internal-profile-accent'], undefined);
  assert.equal(f.body.dataset.internalProfileBranded, undefined);
  await open('red;display:none');
  assert.equal(f.body.dataset.internalProfileLabel, undefined);
  assert.equal(f.body.style.values['--profile-label-accent'], undefined);
  await open('#ff8800');
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.body.style.values['--profile-label-accent'], undefined);
});

test('Internal tabs, location pins and Request follow the saved accent, update in place and clear on close', async () => {
  const f = fixture();
  let matrix;
  f.context.document.getElementById = id => id === 'internal-profile-brand-color' ? {
    setAttribute(name, value) { if (name === 'values') matrix = value.trim().split(/\s+/).map(Number); },
  } : null;
  const paintedColor = () => Buffer.from([4, 9, 14].map(i => Math.round(matrix[i] * 255))).toString('hex');
  const open = internalAccent => f.bridge.openInternalProfileMessage(f.event({
    data: { ...f.event().data, profile: { ...profile, internalAccent } },
  }));
  await open('#d8aa42');
  assert.equal(f.body.dataset.internalProfileBranded, 'true');
  assert.equal(paintedColor(), 'd8aa42');
  assert.deepEqual(matrix.slice(15), [0, 0, 0, 1, 0]);
  assert.equal(f.body.style.values['--internal-request-ink'], 'brightness(0)');
  assert.equal(f.body.style.values['--profile-media-tab-indicator-image'], 'linear-gradient(#d8aa42, #d8aa42)');
  assert.equal(f.body.style.values['--internal-profile-accent'], '#d8aa42');
  assert.equal(f.body.style.values['--internal-profile-on-accent'], '#050507');
  await open('#2b9caa');
  assert.equal(paintedColor(), '2b9caa');
  assert.equal(f.body.style.values['--profile-media-tab-indicator-image'], 'linear-gradient(#2b9caa, #2b9caa)');
  assert.equal(f.body.style.values['--internal-profile-accent'], '#2b9caa');
  assert.equal(f.opens.length, 1, 'changing the saved accent does not reopen the profile');
  await open('#201040');
  assert.equal(paintedColor(), '201040');
  assert.equal(f.body.style.values['--internal-profile-on-accent'], '#ffffff');
  assert.equal(f.body.style.values['--internal-request-ink'], 'none');
  for (const invalid of [null, '', 'red', '#ffffff; background: url(https://foreign.invalid)', '#12345']) {
    await open(invalid);
    assert.equal(f.body.dataset.internalProfileBranded, undefined);
    assert.equal(paintedColor(), '6d28ff');
    assert.equal(f.body.style.values['--internal-request-ink'], undefined);
    assert.equal(f.body.style.values['--profile-media-tab-indicator-image'], undefined);
    assert.equal(f.body.style.values['--internal-profile-accent'], undefined);
    assert.equal(f.body.style.values['--internal-profile-on-accent'], undefined);
  }
  await open('#d8aa42');
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.body.dataset.internalProfileBranded, undefined);
  assert.equal(paintedColor(), '6d28ff');
  assert.equal(f.body.style.values['--internal-request-ink'], undefined);
  assert.equal(f.body.style.values['--profile-media-tab-indicator-image'], undefined);
  assert.equal(f.body.style.values['--internal-profile-accent'], undefined);
  assert.equal(f.body.style.values['--internal-profile-on-accent'], undefined);
});

function loadRealGallery(context) {
  const helpers = {
    '03-submit-password-recovery-form.js': ['safeExternalHref', 'safeNativePhotoUrl', 'nativeResponsivePhotoAttrs', 'mobileThumbnailSource', 'normalizedReviewStatus', 'portraitClass', 'customPhotoUrl'],
    '06-rank-label.js': ['escapeOptionValue'],
    '07-shift-window-for-date.js': ['displayText'],
    '15-active-support-role.js': ['escapeHtml'],
    '20-render.js': ['safePublicMediaLikeCount'],
    '12-sync-profile-photo-viewer-window.js': ['uploadedProfilePhotoUrls', 'profilePhotoSrcSet', 'profilePhotoLikeMetadata', 'profilePhotoGalleryItems', 'profilePhotoThumbMarkup', 'galleryMarkup'],
  };
  for (const [file, names] of Object.entries(helpers)) {
    const source = readFileSync(new URL('../src/live-shell/app/' + file, import.meta.url), 'utf8');
    for (const name of names) {
      const fn = source.match(new RegExp('    function ' + name + '\\([^]*?\\n    \\}'))?.[0];
      assert.ok(fn, name);
      vm.runInNewContext(fn, context);
    }
  }
}

test('late VIP counts update text without replacing the activity bar or moving the portrait', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, external: false, publicPayload: { ok: true,
    profile: { ...profile, followerCount: 1, profileViewsToday: 8, metricsUnavailable: false } },
    mediaGate: url => url.startsWith('/api/public/dancers/') ? gate : null });
  const nodes = { modalFollowerCount: {}, modalFollowerLabel: {}, modalProfileViews: {}, modalProfileMetrics: {} };
  f.context.document.getElementById = name => nodes[name] || null;
  f.context.followerNumber = item => item.followerCount;
  f.context.profileViewsToday = item => item.profileViewsToday;
  let rebuilds = 0;
  f.context.profileActivityMetricsMarkup = () => 'replacement';
  f.context.syncProfilePortraitDetails = () => rebuilds++;
  await f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20),
  } }));
  assert.deepEqual(f.opens, [profile.id]);
  assert.equal(nodes.modalProfileViews.textContent, undefined);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(nodes.modalFollowerCount.textContent, '1');
  assert.equal(nodes.modalFollowerLabel.textContent, 'Follower');
  assert.equal(nodes.modalProfileViews.textContent, '8');
  assert.equal(nodes.modalProfileMetrics.innerHTML, undefined);
  assert.equal(rebuilds, 0);
  assert.deepEqual(f.opens, [profile.id]);
  f.bridge.closeInternalProfileFrame();
});

test('VIP replaces the tapped portrait and its approved crop as each is ready, independent of a stalled tile', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile: { ...profile, videos: [] } },
    mediaGate: url => url.startsWith('/api/internal/photo/' + id(3)) ? gate : null });
  const card = 'https://example.invalid/card.jpg', crop = 'https://example.invalid/crop.jpg';
  const paints = [];
  const avatar = { classList: { add() {} }, style: { setProperty() {} }, querySelector() {} };
  f.context.document.getElementById = name => name === 'modalProfileAvatar' ? avatar : null;
  f.context.setProfileMainPhoto = url => paints.push(['portrait', url]);
  f.context.renderProfileMediaLibrary = () => paints.push(['row', avatar.style.backgroundImage, f.context.modalGallery.profilePhotoItems.length]);
  f.context.window.Image = class {
    async decode() { this.complete = true; this.naturalWidth = 640; }
  };
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20), initialPhotoUrl: card,
    vipCard: { avatar: { url: crop, revision: profile.avatarRevision } },
  } }));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(paints[0], ['row', `url('${crop}')`, 1]);
    assert.equal(avatar.style.backgroundImage, `url('blob:protected-media'), url('${crop}')`);
    assert.deepEqual(paints.find(([kind]) => kind === 'portrait'), ['portrait', 'blob:protected-media']);
    assert.equal(f.context.modalGallery.profilePhotoItems.length, 1);
  } finally { release(); await opening; }
  assert.deepEqual(paints.at(-1), ['row', `url('blob:protected-media'), url('${crop}')`, 2]);
  f.bridge.closeInternalProfileFrame();
});

test('VIP opening keeps the card painted and reserves the final positions of out-of-order photos', async () => {
  let finishDecode, finishPinned;
  const decoding = new Promise(resolve => { finishDecode = resolve; });
  const pinned = new Promise(resolve => { finishPinned = resolve; });
  const current = { ...profile, photos: [profile.photos[1], profile.photos[0], { id: id(6) }], videos: [] };
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile: current },
    mediaGate: url => url.startsWith('/api/internal/photo/' + id(3)) ? pinned : null });
  loadRealGallery(f.context);
  const library = readFileSync(new URL('../src/live-shell/app/12-sync-profile-photo-viewer-window.js', import.meta.url), 'utf8');
  vm.runInNewContext(library.match(/    function renderProfileMediaLibrary\([^]*?\n    \}/)[0], f.context);
  const counts = [], swaps = [];
  let markup, objectIndex = 0;
  const decoded = [];
  f.context.window.Image = class {
    dataset = {};
    getAttribute(name) { return this[name]; }
    removeAttribute(name) { delete this[name]; }
    async decode() {
      if (this.src === primaryUrl) await decoding;
      this.complete = true; this.naturalWidth = 640; decoded.push(this);
    }
  };
  let primaryUrl;
  const fetch = f.context.fetch;
  f.context.fetch = async (url, options) => {
    const response = await fetch(url, options);
    return { ...response, blob: async () => ({ url }) };
  };
  f.context.URL.createObjectURL = blob => {
    const url = 'blob:https://example.invalid/media-' + ++objectIndex;
    if (blob.url.includes('/photo/' + id(2))) primaryUrl = url;
    return url;
  };
  f.context.renderStableMediaMarkup = (_, html) => { markup = html; };
  f.context.profileMediaSentinel = () => {};
  f.context.syncProfileMediaTabCounts = value => counts.push(value);
  const previous = { dataset: { imageState: 'ready' }, replaceWith(image) { swaps.push(image); } };
  f.context.modalName = { textContent: profile.stage_name };
  f.context.modalImage = { dataset: {}, querySelector: () => previous, setAttribute() {} };
  const portrait = readFileSync(new URL('../src/live-shell/app/11-post-verified-shift.js', import.meta.url), 'utf8');
  vm.runInNewContext(portrait.match(/    function setProfileMainPhoto\([^]*?\n    \}/)[0], f.context);
  const card = 'https://example.invalid/card.jpg';
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20), initialPhotoUrl: card,
  } }));
  const cells = () => Array.from(markup.matchAll(/data-stable-media-key="([^"]+)"/g), match => match[1]);
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.opens, [profile.id]);
    assert.equal(f.bridge.profile().mainPhotoUrl, card);
    assert.deepEqual(swaps, []);
    assert.deepEqual(cells(), ['photo:' + id(2), 'pending:' + id(3), 'photo:' + id(6)]);
    assert.equal(f.context.modalGallery.profilePhotoItems.length, 2, 'paint the ready third tile in its final position');
    assert.ok(markup.includes(card));
    finishPinned();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(cells(), [2, 3, 6].map(n => 'photo:' + id(n)));
    assert.ok(markup.includes(card));
  } finally { finishPinned(); finishDecode(); await opening; }
  assert.equal(swaps.length, 1);
  assert.equal(swaps[0], decoded.find(image => image.src === primaryUrl), 'mount the actual decoded image, without another load');
  assert.equal(previous.dataset.imageState, 'ready');
  assert.equal(swaps[0].dataset.imageState, 'ready');
  assert.equal(swaps[0].src, f.bridge.profile().mainPhotoUrl);
  assert.ok(!markup.includes(card));
  assert.deepEqual([...new Set(counts)], [3]);
  assert.equal(f.context.modalGallery.profilePendingPhotoIds, null);
  assert.deepEqual(f.opens, [profile.id]);
  f.bridge.closeInternalProfileFrame();
});

test('an undecodable portrait keeps the approved card photo in the viewer and gallery', async () => {
  const f = fixture({ staff: true });
  f.context.window.Image = class { async decode() { throw new Error('bad image'); } };
  const card = 'https://example.invalid/portrait.jpg';
  const event = f.event();
  event.data.profile = { ...profile, initialPhotoUrl: card };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.bridge.profile().mainPhotoUrl, card);
  assert.equal(f.bridge.profile().submittedPhotos[0].imageUrl, card);
  assert.equal(f.context.modalGallery.profilePendingPhotoIds, null);
  f.bridge.closeInternalProfileFrame();
});

test('authorized staff object URLs render real gallery images instead of black fallback tiles', async () => {
  const f = fixture({ staff: true });
  let objectIndex = 0;
  const revoked = [];
  f.context.URL.createObjectURL = () => `blob:https://example.invalid/media-${++objectIndex}`;
  f.context.URL.revokeObjectURL = url => revoked.push(url);
  await f.bridge.openInternalProfileMessage(f.event());
  loadRealGallery(f.context);
  const viewed = f.bridge.profile();
  const markup = f.context.galleryMarkup(viewed, 0);
  assert.equal((markup.match(/<img /g) || []).length, profile.photos.length);
  assert.doesNotMatch(markup, /<span class="portrait/);
  for (const photo of viewed.submittedPhotos) {
    assert.ok(markup.includes(`src="${photo.imageUrl}"`));
    assert.ok(markup.includes(`data-photo-url="${photo.imageUrl}"`), 'the full photo still opens');
    assert.equal(f.context.safeExternalHref(photo.imageUrl), '', 'object URLs are never navigation links');
  }
  assert.equal(viewed.requestsTonight, profile.requestsTonight);
  assert.equal(viewed.venue, profile.venueName);
  assert.equal(viewed.scheduled, true);
  assert.equal(f.body.dataset.internalProfileAudience, 'staff');
  const imageUrls = viewed.submittedPhotos.map(photo => photo.imageUrl);
  f.bridge.closeInternalProfileFrame();
  await Promise.resolve();
  for (const url of imageUrls) assert.ok(revoked.includes(url), 'private image URLs are released on close');
});

test('native photos accept same-origin objects and public images without widening URL or approval rules', () => {
  const f = fixture(); loadRealGallery(f.context);
  for (const url of ['blob:https://example.invalid/photo', 'https://images.example/photo.jpg']) {
    assert.equal(f.context.nativeResponsivePhotoAttrs(url), `src="${url}"`);
  }
  for (const url of ['javascript:alert(1)', 'data:text/html,test', 'blob:https://foreign.invalid/photo', 'blob:null/photo', 'blob:invalid', 'blob:https://example.invalid/a\nb']) {
    assert.equal(f.context.nativeResponsivePhotoAttrs(url), '', url);
  }
  assert.equal(f.context.nativeResponsivePhotoAttrs('blob:https://example.invalid/"onerror="bad'), 'src="blob:https://example.invalid/&quot;onerror=&quot;bad"');
  const pending = { status: 'Verified', photoStatus: 'Approved', mainPhotoUrl: 'blob:https://example.invalid/photo',
    submittedPhotos: [{ id: 'pending', imageUrl: 'blob:https://example.invalid/photo', reviewStatus: 'pending' }] };
  assert.equal(f.context.uploadedProfilePhotoUrls(pending).length, 0, 'URL support cannot expose an unapproved photo');
  assert.match(f.context.nativeResponsivePhotoAttrs('https://images.example/master.jpg', 'https://images.example/320.jpg 320w, https://images.example/640.jpg 640w'),
    /^src="https:\/\/images.example\/320.jpg" srcset="/, 'public responsive delivery is preserved');
});

for (const close of [false, true]) test(`dashboard reveals confirmed Home content before video metadata or image decodes, with close ${close}`, async () => {
  const source = { id: profile.id, slug: 'star', stageName: 'Star', city: profile.city, verified: true };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: source } });
  let finish;
  const blocked = new Promise(resolve => { finish = resolve; });
  const views = [];
  const image = { decode: () => blocked };
  f.context.document.querySelector = selector => selector.includes('profile-featured-photo') ? image : null;
  f.context.document.querySelectorAll = selector => selector.includes('data-profile-photo-index') ? [image, image, image] : [];
  f.context.openProfileModal = () => blocked;
  f.context.recordProfileOpen = profile => views.push(profile.id);
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: source.id, slug: source.slug,
  } }));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.body.dataset.internalProfilePresented, 'true');
    assert.deepEqual(views, [source.id]);
    if (close) f.bridge.closeInternalProfileFrame();
  } finally { finish(); await opening; }
  assert.equal(f.body.dataset.internalProfilePresented, close ? undefined : 'true');
  assert.deepEqual(f.messages.map(([event]) => event.type), ['mydancr:internal-profile-shown', ...(close ? ['mydancr:internal-profile-close'] : [])]);
  assert.deepEqual(views, [source.id]);
  f.bridge.closeInternalProfileFrame();
});

for (const role of ['staff', 'table', 'vip']) test(`${role} opens on confirmation while secondary stats and photos fill reserved slots`, async () => {
  let finish;
  const blocked = new Promise(resolve => { finish = resolve; });
  const f = fixture({ staff: role !== 'table', generic: true, external: false,
    publicPayload: { ok: true, profile: { ...profile, profileViewsToday: 18, followerCount: 9 } },
    mediaGate: url => url.includes('/profile/') ? undefined : blocked });
  const opening = role === 'vip' ? f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20),
  } })) : f.bridge.openInternalProfileMessage(f.event());
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.messages.at(-1)?.[0].type, 'mydancr:internal-profile-shown');
    assert.equal(f.bridge.profile().metricsUnavailable, true);
    if (role !== 'table') assert.deepEqual(Array.from(f.context.modalGallery.profilePendingPhotoIds), [id(2), id(3)]);
  } finally { finish(); await opening; }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.bridge.profile().profileViewsToday, 18);
  assert.deepEqual(Array.from(f.bridge.profile().galleryPhotoIds), [id(2), id(3)]);
  assert.equal(f.messages.length, 1);
  f.bridge.closeInternalProfileFrame();
});

test('closing while staff media is pending prevents a late photo or stat from reopening the profile', async () => {
  let finish;
  const blocked = new Promise(resolve => { finish = resolve; });
  const f = fixture({ staff: true, external: false, mediaGate: () => blocked });
  const opening = f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.messages.at(-1)?.[0].type, 'mydancr:internal-profile-shown');
  f.bridge.closeInternalProfileFrame();
  finish();
  await opening;
  assert.equal(f.bridge.profile(), null);
  assert.deepEqual(f.messages.map(([event]) => event.type), ['mydancr:internal-profile-shown', 'mydancr:internal-profile-close']);
});

test('a stale dashboard photo cannot appear under the confirmed portrait', async () => {
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: { id: profile.id, slug: 'star', stageName: 'Star',
    verified: true, primaryPhotoUrl: '/new.jpg', primaryPhotoSrcSet: '/new-small.jpg 320w' } } });
  f.body.style.setProperty('--profile-opening-photo', 'stale-photo');
  await f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, slug: 'star', initialPhotoUrl: 'https://example.invalid/old.jpg',
  } }));
  assert.equal(f.body.style.values['--profile-opening-photo'], undefined);
  assert.equal(f.bridge.profile().mainPhotoUrl, '/new.jpg');
  f.bridge.closeInternalProfileFrame();
});

test('the dashboard viewer does not transfer Going to another shift of the same dancer', async () => {
  const source = { id: id(1), slug: 'star', stageName: 'Star', city: 'Las Vegas', verified: true, shiftId: id(5) };
  for (const savedShift of [id(4), id(5)]) {
    const f = fixture({ generic: true, publicPayload: { ok: true, profile: source } });
    await f.bridge.openPublicProfileMessage(f.event({ data: {
      type: 'mydancr:public-profile-open', profileId: source.id, slug: source.slug, actions: { goingShiftIds: [savedShift] },
    } }));
    assert.equal(f.context.goingTonightSavedByProfile[source.shiftId], savedShift === source.shiftId);
    f.bridge.closeInternalProfileFrame();
  }
});

test('customer profiles use one public read, retain public actions and use MyDancr colors', async () => {
  const source = { id: id(1), slug: 'star', stageName: 'Star', city: 'Las Vegas', verified: true, venueSlug: 'spearmint-rhino',
    primaryPhotoUrl: 'https://example.invalid/photo.jpg', primaryPhotoSrcSet: '/card.jpg 320w, /large.jpg 640w',
    locationStatus: 'club_confirmed', locationVerificationExpiresAt: new Date(Date.now() + 60_000).toISOString() };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: source } });
  f.body.dataset.internalVenueBrand = 'talk-of-the-town';
  f.body.style.setProperty('--profile-media-tab-indicator-image', 'linear-gradient(#d8aa42, #d8aa42)');
  f.body.style.setProperty('--internal-profile-accent', '#d8aa42');
  f.body.style.setProperty('--internal-profile-on-accent', '#050507');
  const event = f.event({ data: { type: 'mydancr:public-profile-open', profileId: source.id, slug: source.slug, initialPhotoUrl: 'https://example.invalid/card.jpg' } });
  await f.bridge.openPublicProfileMessage(event);
  await f.bridge.openPublicProfileMessage(event);
  assert.deepEqual(f.opens, [source.id]);
  assert.equal(f.fetches.length, 1);
  assert.equal(f.fetches[0].url, '/api/public/dancers/star');
  assert.equal(f.fetches[0].options.headers, undefined, 'No staff authorization or media endpoint');
  assert.equal(f.bridge.profile().internalRoster, undefined, 'Normal Follow, Share, Going and media behavior remains available');
  assert.equal(f.bridge.profile().scheduled, true);
  assert.equal(f.bridge.profile().mainPhotoUrl, source.primaryPhotoUrl);
  assert.equal(f.body.style.values['--profile-opening-photo'], "url('https://example.invalid/card.jpg')", 'the tapped photo stays underneath the decoding main portrait');
  assert.equal(f.body.dataset.internalProfileAudience, 'public');
  assert.equal(f.body.dataset.internalVenueBrand, undefined, 'Public profiles clear any previous Internal club theme');
  assert.equal(f.body.style.values['--profile-media-tab-indicator-image'], undefined, 'Public media tabs retain the MyDancr color');
  assert.equal(f.body.style.values['--internal-profile-accent'], undefined, 'Public location pins retain the MyDancr color');
  assert.equal(f.body.style.values['--internal-profile-on-accent'], undefined, 'Public actions retain the MyDancr label color');
  const modal = { dataset: {}, querySelector: () => null };
  vm.runInNewContext(modalIdentity + '\nopenProfileModal("selected");', {
    citySelect: { value: source.city }, findProfile: () => f.bridge.profile(), profileModal: modal, modalGallery: f.context.modalGallery,
  });
  assert.equal(modal.dataset.venueBrand, '');
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.body.style.values['--profile-opening-photo'], undefined);
});

test('VIP profiles replace Free Entry with a queue action and update Added without reopening or fetching', async () => {
  const publicSource = { id: id(1), slug: 'aria', stageName: 'Aria', city: 'Las Vegas', verified: true };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: publicSource } });
  const event = f.event({ data: { type: 'mydancr:public-profile-open', profileId: id(1), slug: 'aria',
    vipRequest: { added: false, disabled: false, message: '' } } });
  await f.bridge.openPublicProfileMessage(event);
  const profile = f.bridge.profile();
  assert.equal(profile.vipProfile, true);
  const gridSource = readFileSync('src/live-shell/app/12-sync-profile-photo-viewer-window.js', 'utf8');
  const grid = gridSource.match(/    function profileModalGridMarkup\([^]*?\n    \}/)[0];
  vm.runInNewContext(grid, f.context);
  Object.assign(f.context, {
    shiftStatus: () => ({}), isWorkingTonight: () => false, shiftsMarkup: () => 'club',
    profileLocationStatusTile: () => '', liveProfileModalActionsMarkup: () => 'Follow Share',
    liveProfileGoingActionsMarkup: () => assert.fail('VIP must not offer I’m Going'), dancerClubDealState: () => assert.fail('VIP must not show Free Entry'),
    profileDealTileMarkup: () => assert.fail('VIP must not render a deal tile'),
    dancerProfileTonightTravelActionsMarkup: () => assert.fail('No secondary upcoming Free Entry'),
  });
  const markup = f.context.profileModalGridMarkup(profile);
  assert.match(markup, /data-vip-profile-request/); assert.match(markup, />Request<\/button>/);
  assert.match(markup, /Follow Share/);
  assert.match(markup, /profile-tonight-card is-vip-profile/);
  f.bridge.sendVipProfileRequest();
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:vip-profile-request');
  assert.equal(f.messages.at(-1)[0].selected, true);
  assert.equal(f.messages.at(-1)[0].profileId, id(1));
  const button = { setAttribute(key, value) { this[key] = value; } }, status = {};
  const action = { querySelector: selector => selector === '[data-vip-profile-request]' ? button : null };
  f.context.document.querySelector = selector => ({
    '.vip-profile-queue': action,
    '#profileModal > .internal-profile-request-status': status,
  })[selector] ?? null;
  await f.bridge.openPublicProfileMessage({ ...event, data: { ...event.data, vipRequest: { added: true, disabled: false, message: '' } } });
  assert.equal(button['aria-pressed'], 'true');
  assert.equal(button.textContent, 'Requested');
  assert.equal(button.disabled, false);
  assert.equal(f.fetches.length, 1); assert.equal(f.opens.length, 1);
  assert.equal(f.bridge.profile(), profile, 'keep media and scroll state mounted');
  f.bridge.sendVipProfileRequest();
  assert.equal(f.messages.at(-1)[0].selected, false);
  await f.bridge.openPublicProfileMessage(event);
  assert.equal(button['aria-pressed'], 'false');
  assert.equal(button.textContent, 'Request');
  const messages = f.messages.length;
  await f.bridge.openPublicProfileMessage({ ...event, data: { ...event.data, vipRequest: { added: false, disabled: true, message: '<unavailable>' } } });
  assert.equal(status.textContent, '<unavailable>');
  assert.equal(button.disabled, true);
  assert.match(f.bridge.vipProfileRequestActionsMarkup(profile), /&lt;unavailable&gt;/);
  f.bridge.sendVipProfileRequest(); assert.equal(f.messages.length, messages);
  assert.equal(f.messages.some(([message]) => message.type === 'mydancr:internal-profile-close'), false);
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-close');
  await f.bridge.openPublicProfileMessage({ ...event, data: { ...event.data, vipRequest: undefined } });
  assert.equal(f.bridge.profile().vipProfile, false, 'VIP actions must not leak into ordinary customer profiles');
  assert.equal(f.bridge.vipProfileRequestActionsMarkup(f.bridge.profile()), '');
  Object.assign(f.context, {
    liveProfileGoingActionsMarkup: () => 'I’m Going', dancerClubDealState: () => ({ key: 'none' }),
    dancerProfileTonightTravelActionsMarkup: () => '',
  });
  const customerMarkup = f.context.profileModalGridMarkup(f.bridge.profile());
  assert.match(customerMarkup, /I’m Going/);
  assert.doesNotMatch(customerMarkup, /is-vip-profile|data-vip-profile-request/);
});

test('customer viewer rejects private, unverified, mismatched and foreign profile responses', async () => {
  for (const payload of [{ ok: false }, { ok: true, profile: { id: id(2), verified: true } }, { ok: true, profile: { id: id(1), verified: false } }]) {
    const f = fixture({ generic: true, publicPayload: payload });
    const event = f.event({ data: { type: 'mydancr:public-profile-open', profileId: id(1), slug: 'star' } });
    await f.bridge.openPublicProfileMessage({ ...event, origin: 'https://foreign.invalid' });
    await f.bridge.openPublicProfileMessage({ ...event, source: {} });
    assert.equal(f.fetches.length, 0);
    await assert.rejects(f.bridge.openPublicProfileMessage(event), /Profile unavailable/);
    assert.deepEqual(f.opens, []);
    assert.equal(f.bridge.profile(), null);
  }
});

test('closing a customer profile aborts its request and ignores its late response', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, mediaGate: () => pending, publicPayload: { ok: true, profile: { id: id(1), verified: true } } });
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: { type: 'mydancr:public-profile-open', profileId: id(1), slug: 'star' } }));
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.fetches[0].options.signal.aborted, true);
  release(); await opening;
  assert.deepEqual(f.opens, []);
  assert.equal(f.bridge.profile(), null);
});

test('a public press warms just one read which the matching click takes over', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const dancer = { id: id(1), slug: 'aria', stageName: 'Aria', city: 'Las Vegas', verified: true };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: dancer }, mediaGate: () => gate });
  f.context.preparePublicProfile(id(1), 'aria');
  assert.equal(f.fetches.length, 1);
  assert.equal(f.fetches[0].url, '/api/public/dancers/aria');
  assert.equal(f.fetches[0].options.cache, 'no-store');
  assert.equal(f.fetches[0].options.headers, undefined);
  assert.deepEqual(f.opens, []);
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: id(1), slug: 'aria',
  } }));
  release(); await opening;
  assert.equal(f.fetches.length, 1);
  assert.deepEqual(f.opens, [id(1)]);
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.fetches[0].options.signal.aborted, true);
});

test('a finished public press opens directly with the verified stats and gallery, bypassing the temporary card', async () => {
  const dancer = { id: id(1), slug: 'aria', stageName: 'Aria', city: 'Las Vegas', verified: true,
    followerCount: 7, goingCount: 4, profileViewsToday: 11, galleryPhotoUrls: ['portrait', 'pinned'] };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: dancer } });
  let receive;
  const paints = [];
  Object.assign(f.context, {
    loadShellStyles: async () => {}, canWarmAdjacentVideo: () => false,
    mapLiveDancer: data => ({ ...data }),
    openProfileModal: (id, options) => paints.push({ id, options, profile: f.bridge.profile() }),
  });
  f.context.document.addEventListener = () => {};
  f.context.window.addEventListener = (type, handler) => { if (type === 'message') receive = handler; };
  f.bridge.initializeInternalProfileFrame();
  const link = { profileId: dancer.id, slug: dancer.slug };
  receive(f.event({ data: { type: 'mydancr:public-profile-prefetch', ...link } }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(paints, []);
  receive(f.event({ data: { type: 'mydancr:public-profile-open', ...link, dashboardCard: { stageName: 'Aria' } } }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.fetches.length, 1);
  assert.equal(paints.length, 1);
  assert.equal(paints[0].options.fillCard, false);
  assert.equal(paints[0].profile.followerCount, 7);
  assert.equal(paints[0].profile.goingCount, 4);
  assert.equal(paints[0].profile.profileViewsToday, 11);
  assert.deepEqual(paints[0].profile.galleryPhotoUrls, dancer.galleryPhotoUrls);
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
});

test('cancelled presses, saving data and a different dancer never show a speculative profile', async () => {
  const dancer = { id: id(2), slug: 'bea', stageName: 'Bea', city: 'Las Vegas', verified: true };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: dancer } });
  f.context.window.navigator = { connection: { saveData: true } };
  f.context.preparePublicProfile(id(1), 'aria');
  assert.equal(f.fetches.length, 0);
  f.context.window.navigator.connection.saveData = false;
  f.context.preparePublicProfile(id(1), 'aria');
  f.context.cancelPublicProfilePress();
  assert.equal(f.fetches[0].options.signal.aborted, true);
  f.context.preparePublicProfile(id(1), 'aria');
  await f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: id(2), slug: 'bea',
  } }));
  assert.equal(f.fetches[1].options.signal.aborted, true);
  assert.equal(f.fetches[2].url, '/api/public/dancers/bea');
  assert.deepEqual(f.opens, [id(2)]);
});

test('even slow primary images cannot delay the authorized staff viewer or compete with videos', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, mediaGate: () => pending });
  const event = f.event(); event.data.profile = { ...profile, initialPhotoUrl: 'blob:https://example.invalid/card' };
  const opening = f.bridge.openInternalProfileMessage(event);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.opens, [profile.id]);
  assert.equal(f.bridge.profile().mainPhotoUrl, event.data.profile.initialPhotoUrl);
  assert.equal(f.fetches.find(item => item.url.includes('/photo/' + id(2))).options.priority, 'high');
  assert.equal(f.fetches.find(item => item.url.includes('/video-poster/')).options.priority, 'low');
  assert.ok(!f.fetches.some(item => item.url.startsWith('/api/internal/video/')));
  release(); await opening;
  const videos = () => f.fetches.filter(item => item.url.startsWith('/api/internal/video/'));
  assert.equal(videos().length, 0, 'only the poster is needed to browse the profile');
  const clip = f.bridge.profile().internalVideos[0];
  assert.equal(await clip.loadVideoUrl(), 'blob:protected-media');
  assert.equal(await clip.loadVideoUrl(), 'blob:protected-media');
  assert.equal(videos().length, 1, 'replaying reuses the authorized video');
  f.bridge.closeInternalProfileFrame();
  assert.equal(await clip.loadVideoUrl(), '', 'closed profiles cannot start private downloads');
});

test('a VIP request card without a public slug opens through the venue-authorized read', async () => {
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile } });
  const data = { type: 'mydancr:public-profile-open', profileId: profile.id };
  await f.bridge.openPublicProfileMessage(f.event({ data }));
  assert.equal(f.fetches.length, 0);
  await f.bridge.openPublicProfileMessage(f.event({ data: { ...data, vipVenueId: id(20) } }));
  assert.deepEqual(f.opens, [profile.id]);
  assert.match(f.fetches[0].url, /\/api\/internal\/profile\//);
  assert.ok(f.fetches[0].url.includes(id(20)));
  assert.ok(f.fetches[0].options.headers.authorization);
});

function vipCardFixture(options = {}) {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile }, ...options,
    mediaGate: url => url.startsWith('/api/internal/profile/') ? gate : null });
  const views = [], queue = { setAttribute() { assert.fail('no Request reset during authorization'); } };
  const city = { style: {} }, gallery = {}, image = {}, shift = { style: {}, querySelector: () => null };
  Object.assign(f.context, {
    modalMediaPhotoCount: {}, modalMediaTvCount: {}, modalMediaEmpty: {}, modalCity: city,
    modalProfileAvatar: { style: {} }, recordProfileOpen: item => views.push(item.id),
    syncProfilePortraitDetails() { assert.fail('the portrait and Request must stay mounted'); },
  });
  f.context.document.getElementById = name => name === 'modalCity' ? city : null;
  f.context.document.querySelectorAll = selector => selector.includes('#modalImage') ? [image, gallery] : [];
  f.context.document.querySelector = selector => selector === '.vip-profile-queue' ? {
    querySelector: name => name === '[data-vip-profile-request]' ? queue : {},
  } : selector === '#profileModal .profile-shift-card' ? shift : null;
  const data = { type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20),
    initialPhotoUrl: 'blob:https://example.invalid/tapped-photo',
    vipCard: { stageName: profile.stage_name, venueName: profile.venueName, workingNow: true },
    vipRequest: { added: false, disabled: false, message: '' } };
  const thumb = { dataset: { photoUrl: data.initialPhotoUrl } };
  f.context.modalGallery.querySelector = selector => selector === '[data-profile-photo-index="0"]' ? thumb : null;
  return { ...f, data, views, city, image, gallery, thumb, release };
}

test('a VIP opening photo remains visible while an unknown status is hidden', async () => {
  const f = vipCardFixture();
  delete f.data.vipCard.workingNow;
  f.data.vipCard.avatar = { url: 'https://example.invalid/crop.jpg', revision: profile.avatarRevision, focalX: 0, focalY: 22 };
  f.context.shiftStatus = () => ({});
  f.context.shiftsMarkup = () => 'Working Now';
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  assert.equal(f.context.document.querySelector('#profileModal .profile-shift-card').style.visibility, 'hidden');
  assert.equal(f.context.modalProfileAvatar.style.visibility, 'visible');
  assert.equal(f.bridge.profile().avatarPhotoUrl, f.data.vipCard.avatar.url);
  assert.equal(f.bridge.profile().avatarPhotoFocalX, 0);
  assert.equal(f.bridge.profile().avatarPhotoFocalY, 22);
  f.release();
  await opening;
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
});

test('VIP opens the homepage modal from the tapped card before the read and hydrates it exactly once', async () => {
  const f = vipCardFixture();
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  assert.deepEqual(f.opens, [profile.id]);
  assert.equal(f.bridge.profile().mainPhotoUrl, f.data.initialPhotoUrl);
  assert.equal(f.bridge.profile().avatarPhotoUrl, '');
  assert.equal(f.context.modalProfileAvatar.style.visibility, 'hidden');
  assert.equal(f.bridge.profile().name, profile.stage_name);
  assert.equal(f.bridge.profile().scheduled, true);
  assert.equal(f.bridge.profile().submittedPhotos, undefined);
  assert.equal(f.image.inert, true);
  assert.equal(f.gallery.inert, true);
  assert.equal(f.city.style.visibility, 'hidden');
  assert.equal(f.fetches.length, 1);
  assert.deepEqual(f.views, []);
  assert.ok(!f.messages.some(([event]) => event.type === 'mydancr:internal-profile-shown'), 'no early VIP reveal');
  f.release(); await opening;
  assert.deepEqual(f.opens, [profile.id], 'no second open after the gallery arrives');
  assert.deepEqual(f.views, [profile.id]);
  assert.equal(f.image.inert, false);
  assert.equal(f.gallery.inert, false);
  assert.equal(f.city.style.visibility, '');
  assert.equal(f.city.textContent, profile.city);
  assert.equal(f.thumb.dataset.stableMediaKey, 'photo:' + profile.photos[0].id);
  assert.equal(f.bridge.profile().submittedPhotos.length, profile.photos.length);
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
});

for (const warm of [false, true]) test(`VIP ${warm ? 'prefetched' : 'cold'} opening keeps the roster counts without a second profile or video load`, async () => {
  const f = vipCardFixture({ external: false, publicPayload: { ok: true, profile: { ...profile, is_public: true, requestsTonight: 0 } } });
  const counts = [];
  f.data.vipCard.summary = { photoCount: 2, videoCount: 1, followerCount: 7, profileViewsToday: 18 };
  f.context.syncProfileMediaTabCounts = (...values) => counts.push(values);
  f.context.loadProfileMyDancrTv = () => assert.fail('clips already arrived with the scoped profile');
  if (warm) {
    f.release();
    await f.bridge.requestVipProfile(profile.id, f.data.vipVenueId);
  }
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  if (!warm) {
    assert.equal(f.bridge.profile().followerCount, 7);
    assert.equal(f.bridge.profile().profileViewsToday, 18);
    assert.equal(f.gallery.inert, true);
    assert.deepEqual(counts, [[2, 1]]);
    f.release();
  }
  await opening;
  assert.equal(f.bridge.profile().metricsUnavailable, false);
  assert.equal(f.bridge.profile().profileViewsToday, 18);
  assert.equal(f.context.modalGallery.profileTvVideos[0].id, id(4));
  assert.ok(counts.length && counts.every(([photos, videos]) => photos === 2 && videos === 1));
  assert.equal(f.fetches.filter(({ url }) => url.startsWith('/api/public/dancers/')).length, 0);
  assert.deepEqual(f.opens, [profile.id]);
  f.bridge.closeInternalProfileFrame();
});

test('a fresh roster-only response clears stale public counts and replaces outdated media totals', async () => {
  const f = vipCardFixture({ publicPayload: { ok: true, profile: { ...profile, is_public: false, videos: [] } } });
  f.data.vipCard.summary = { photoCount: 4, videoCount: 1, followerCount: 7, profileViewsToday: 18 };
  const counts = [];
  f.context.syncProfileMediaTabCounts = (...values) => counts.push(values);
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  f.release();
  await opening;
  assert.equal(f.bridge.profile().metricsUnavailable, true);
  assert.equal(f.bridge.profile().followerCount, undefined);
  assert.deepEqual(counts.at(-1), [2, 0]);
  assert.equal(f.fetches.some(({ url }) => url.startsWith('/api/public/')), false);
  f.bridge.closeInternalProfileFrame();
});

test('the roster city appears with the VIP card and the VIP entrance is cleared on close', async () => {
  const f = vipCardFixture();
  f.data.vipCard.city = 'Miami';
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  assert.equal(f.body.dataset.internalVipProfile, 'true');
  assert.equal(f.city.textContent, 'Miami');
  assert.equal(f.city.style.visibility, '');
  f.release(); await opening;
  assert.equal(f.city.textContent, profile.city);
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.body.dataset.internalVipProfile, undefined);
});

test('when the VIP read is already ready, opening skips the partial profile entirely', async () => {
  const f = vipCardFixture();
  f.release();
  await f.bridge.requestVipProfile(profile.id, id(20));
  await f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  assert.deepEqual(f.opens, [profile.id]);
  assert.deepEqual(f.messages.map(([message]) => message.type), ['mydancr:internal-profile-shown']);
  f.bridge.closeInternalProfileFrame();
});

test('closing the VIP card during authorization never reveals late content or records a view', async () => {
  const f = vipCardFixture();
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  f.bridge.closeInternalProfileFrame();
  f.release();
  await assert.rejects(opening, /Profile unavailable/);
  assert.equal(f.bridge.profile(), null);
  assert.equal(f.gallery.inert, false);
  assert.deepEqual(f.views, []);
  assert.equal(f.fetches.length, 1);
  assert.deepEqual(f.messages.map(([message]) => message.type), ['mydancr:internal-profile-close']);
});

function mountHomepageModal(f) {
  const c = f.context, entrances = [], portraits = [];
  const images = readFileSync('src/live-shell/app/03-submit-password-recovery-form.js', 'utf8');
  const grid = readFileSync('src/live-shell/app/12-sync-profile-photo-viewer-window.js', 'utf8');
  const shifts = readFileSync('src/live-shell/app/07-shift-window-for-date.js', 'utf8');
  const fn = (source, name) => source.match(new RegExp('    function ' + name + '\\([^]*?\\n    }'))[0];
  const featured = { dataset: {} }, badge = {}, body = {};
  const get = c.document.getElementById;
  c.document.getElementById = name => name === 'modalIdentityBadge' ? badge : name === 'modalBody' ? body : get(name);
  Object.assign(c, {
    findProfile: f.bridge.internalProfileMatches, profileDiscoveryCity: item => item.city, shiftStatus: () => ({}),
    profileModal: { dataset: {}, removeAttribute() {}, querySelector: selector => selector === '.profile-featured-column' ? featured : null },
    loadShellStyles: async () => {}, captureProfileReturnContext() {}, modalName: { closest() {} }, modalStatus: {},
    modalProfileMetrics: { querySelector() {} }, modalRank: { setAttribute() {}, removeAttribute() {} },
    modalProfileAvatar: { dataset: {}, style: { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } }, setAttribute() {} }, modalProfileAvatarBorder: {},
    profileActivityMetricsMarkup: () => '', setProfileMainPhoto: url => portraits.push(url), profilePhotoSrcSet: () => '',
    initializeProfileMediaLibrary() { c.modalGallery.profileTvVideos = []; }, setProfileMediaTab() {},
    modalMediaSocials: { replaceChildren() {} }, modalBody: body, profileLocationStatusTile: () => '',
    liveProfileModalActionsMarkup: () => '', profileVenueDestinationMarkup: item => item.venue,
    syncProfilePortraitDetails() { entrances.push(body.innerHTML); },
    profileBackdrop: { classList: { add() {} }, setAttribute() {} },
    refreshOpenProfileWorkingAlert() {}, resetProfileModalScroll() {}, focusProfileModalStart() {}, syncOverlayScrollLock() {},
  });
  vm.runInNewContext([fn(shifts, 'isWorkingTonight'), fn(grid, 'uploadedProfilePhotoUrls'), fn(grid, 'shiftsMarkup'),
    fn(images, 'avatarPhotoPosition'), fn(images, 'responsiveCssImageSet'), fn(grid, 'publicAvatarPhotoSrcSet'),
    fn(grid, 'publicAvatarPhotoUrl'), fn(grid, 'publicProfilePhotoUrl'), fn(grid, 'publicProfilePhotoSrcSet'),
    fn(grid, 'profileModalGridMarkup'), fn(modalSource, 'profileAvatarPreview'), fn(modalSource, 'openProfileModal')].join('\n'), c);
  return { c, entrances, portraits, featured, body };
}

test('a club card without a confirmed crop never puts the roster picture in the avatar', () => {
  const f = fixture({ generic: true, staff: true });
  const { c, portraits } = mountHomepageModal(f);
  Object.assign(c, {
    modalCity: { style: {} }, modalMediaEmpty: {}, isShiftLocationVerificationCurrent: () => false,
    profileModalGridMarkup: () => '', canWarmAdjacentVideo: () => false,
  });
  let receive;
  c.document.addEventListener = () => {};
  c.window.addEventListener = (name, handler) => { if (name === 'message') receive = handler; };
  f.bridge.initializeInternalProfileFrame();
  receive(f.event({ data: { type: 'mydancr:dashboard-profile-card', profileId: profile.id,
    initialPhotoUrl: 'https://example.invalid/club-card', card: { stageName: 'Aria', workingNow: true } } }));
  assert.deepEqual(portraits, ['https://example.invalid/club-card']);
  assert.equal(c.modalProfileAvatar.style.visibility, 'hidden');
  assert.equal(c.modalProfileAvatar.style.backgroundImage, undefined);
});

for (const known of [true, false]) test(`guest avatar ${known ? 'keeps its crop through a delayed read' : 'waits for missing crop data'} without showing the card portrait`, async () => {
  let receive, release;
  const gate = new Promise(resolve => { release = resolve; });
  const confirmed = { id: profile.id, slug: profile.slug, stageName: 'Aria', city: 'Las Vegas', verified: true,
    primaryPhotoUrl: 'https://example.invalid/portrait', avatarPhotoUrl: 'https://example.invalid/avatar',
    avatarPhotoSrcSet: 'https://example.invalid/avatar-small 96w', avatarPhotoFocalX: 0, avatarPhotoFocalY: 27 };
  const f = fixture({ generic: true, publicPayload: { ok: true, profile: confirmed }, mediaGate: () => gate });
  const { c, portraits } = mountHomepageModal(f);
  Object.assign(c, {
    canWarmAdjacentVideo: () => false, modalCity: { style: {} }, modalMediaEmpty: {},
    isShiftLocationVerificationCurrent: () => false, recordProfileOpen() {}, profileModalGridMarkup: () => '', hydrateProfileClubDealQr() {},
  });
  c.document.addEventListener = () => {};
  c.window.addEventListener = (name, handler) => { if (name === 'message') receive = handler; };
  f.bridge.initializeInternalProfileFrame();
  const card = { stageName: 'Aria', city: 'Las Vegas', workingNow: false,
    avatarUrl: known ? confirmed.avatarPhotoUrl : '', avatarSrcSet: known ? confirmed.avatarPhotoSrcSet : '', avatarPosition: known ? '0% 27%' : undefined };
  receive(f.event({ data: { type: 'mydancr:public-profile-open', profileId: profile.id, slug: profile.slug,
    initialPhotoUrl: 'https://example.invalid/card', dashboardCard: card } }));
  const avatar = c.modalProfileAvatar;
  const rendered = () => [avatar.style.backgroundImage, avatar.style['--custom-photo-position'], avatar.style.visibility];
  const expected = ["image-set(url('https://example.invalid/avatar-small') 1x)", '0% 27%', ''];
  assert.deepEqual(rendered(), known ? expected : [undefined, undefined, 'hidden']);
  assert.deepEqual(portraits, ['https://example.invalid/card']);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(c.modalProfileAvatar, avatar);
  assert.deepEqual(rendered(), expected);
  assert.deepEqual(portraits, ['https://example.invalid/card', confirmed.primaryPhotoUrl]);
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
});

test('the real homepage modal renders VIP identity, portrait and Request in one entrance', async () => {
  const f = vipCardFixture();
  const { c, entrances, portraits, featured, body } = mountHomepageModal(f);
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: f.data }));
  assert.deepEqual(portraits, [f.data.initialPhotoUrl]);
  assert.equal(c.modalName.textContent, profile.stage_name);
  assert.equal(featured.dataset.workingNow, 'true');
  assert.match(entrances[0], /Working Now[^]*Synthetic club[^]*data-vip-profile-request[^]*>Request<\/button>/);
  f.release(); await opening;
  assert.equal(entrances.length, 1);
  assert.equal(body.innerHTML, entrances[0]);
  assert.deepEqual(f.views, [profile.id]);
});

test('VIP request changes during authorization and after a failed download never reopen or repaint the profile', async () => {
  let receive, release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile },
    mediaGate: url => {
      if (url.startsWith('/api/internal/profile/')) return gate;
      if (url.startsWith('/api/internal/avatar/')) throw new Error('Unavailable avatar');
    } });
  f.context.canWarmAdjacentVideo = () => false;
  f.context.loadShellStyles = async () => {};
  f.context.document.addEventListener = () => {};
  f.context.window.addEventListener = (name, callback) => { if (name === 'message') receive = callback; };
  f.context.initializeInternalProfileFrame();
  const data = { type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20),
    vipRequest: { added: false, disabled: false, message: '' } };
  const opening = f.bridge.openPublicProfileMessage(f.event({ data }));
  const update = (request, fields = {}, overrides = {}) => receive(f.event({
    data: { ...data, type: 'mydancr:vip-profile-state', vipRequest: request, ...fields }, ...overrides,
  }));
  update({ ...data.vipRequest, added: true });
  release(); await opening;
  assert.match(f.bridge.vipProfileRequestActionsMarkup(f.bridge.profile()), />Requested<\/button>/);
  const reads = f.fetches.length, messages = f.messages.length;
  const button = { textContent: 'Requested', setAttribute() {} };
  f.context.document.querySelector = selector => selector === '.vip-profile-queue' ? {
    querySelector: name => name === '[data-vip-profile-request]' ? button : {},
  } : null;
  update(data.vipRequest, { profileId: id(11) });
  update(data.vipRequest, { vipVenueId: id(21) });
  update(data.vipRequest, {}, { source: {} });
  update(data.vipRequest, {}, { origin: 'https://other.invalid' });
  assert.equal(button.textContent, 'Requested');
  update(data.vipRequest);
  assert.equal(button.textContent, 'Request');
  assert.equal(f.fetches.length, reads, 'even incomplete media does not restart the viewer');
  assert.equal(f.messages.length, messages, 'no repeated shown signal');
  assert.deepEqual(f.opens, [profile.id]);
});

test('VIP intent and opening share one authorized read and reuse the grid photo during slow media downloads', async () => {
  let releaseProfile, releaseMedia;
  const profileGate = new Promise(resolve => { releaseProfile = resolve; });
  const mediaGate = new Promise(resolve => { releaseMedia = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile },
    mediaGate: url => url.startsWith('/api/internal/profile/') ? profileGate : mediaGate });
  const empty = { hidden: false, textContent: 'No approved profile photos yet.' };
  const initials = { textContent: 'SD' };
  const avatar = { classList: { add() {} }, style: { setProperty(name, value) { this[name] = value; } }, querySelector: () => initials };
  f.context.document.getElementById = id => id === 'modalMediaEmpty' ? empty : id === 'modalProfileAvatar' ? avatar : null;
  const warm = f.bridge.requestVipProfile(profile.id, id(20));
  const event = f.event({ data: { type: 'mydancr:public-profile-open', profileId: profile.id, slug: profile.slug,
    vipVenueId: id(20), initialPhotoUrl: 'blob:https://example.invalid/loaded-grid-photo', vipRequest: { added: false, disabled: false, message: '' } } });
  const opening = f.bridge.openPublicProfileMessage(event);
  assert.equal(f.fetches.length, 1, 'touch and click share the same pending request');
  assert.equal(f.opens.length, 0, 'private profiles require the authorized response first');
  releaseProfile(); await warm; await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.opens, [profile.id]);
  assert.equal(f.bridge.profile().mainPhotoUrl, event.data.initialPhotoUrl);
  assert.equal(f.bridge.profile().avatarPhotoUrl, '', 'the visual fallback never overwrites the dedicated avatar data');
  assert.equal(avatar.style.backgroundImage, undefined);
  assert.equal(avatar.style.visibility, 'hidden');
  assert.equal(f.body.style.values['--profile-opening-photo'], `url('${event.data.initialPhotoUrl}')`);
  assert.equal(empty.hidden, true, 'the missing-photo message cannot cover the cached portrait');
  const count = f.fetches.length;
  await f.bridge.openPublicProfileMessage({ ...event, data: { ...event.data, vipRequest: { added: true, disabled: false, message: '' } } });
  assert.equal(f.fetches.length, count, 'queue feedback does not repeat reads or media downloads');
  releaseMedia(); await opening;
  assert.equal(f.fetches.find(item => item.url.startsWith('/api/internal/avatar/')).options.priority, 'high');
  assert.equal(avatar.style.backgroundImage, "url('blob:protected-media')");
  assert.equal(avatar.style.visibility, '');
  assert.equal(f.body.style.values['--profile-opening-photo'], `url('${event.data.initialPhotoUrl}')`, 'the original stays behind the decoding portrait');
  f.bridge.closeInternalProfileFrame();
  assert.equal(f.body.style.values['--profile-opening-photo'], undefined);
  await f.bridge.requestVipProfile(profile.id, id(20));
  assert.equal(f.fetches.filter(item => item.url.startsWith('/api/internal/profile/')).length, 2, 'closing clears private prefetch data');
  f.bridge.closeInternalProfileFrame();
});

test('one VIP row read overlaps the profile read, reuses matching downloads and excludes stale photos', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile },
    mediaGate: url => url.startsWith('/api/internal/profile/') ? gate : null });
  const photos = () => f.fetches.filter(item => item.url.startsWith('/api/internal/photo'));
  const avatars = () => f.fetches.filter(item => item.url.startsWith('/api/internal/avatar/'));
  const fetch = f.context.fetch;
  f.context.fetch = async (url, options) => {
    const response = await fetch(url, options);
    return { ...response, formData: async () => new Map([2, 3, 8].map(n => [id(n), { n }])) };
  };
  f.context.URL.createObjectURL = blob => 'blob:authorized-' + blob.n;
  const warm = f.bridge.requestVipProfile(profile.id, id(20), [id(2), id(3), id(8), id(9)]);
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20),
  } }));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(photos().length, 1);
    assert.equal(avatars().length, 1, 'the crop starts before the profile response');
    assert.equal(new URL(avatars()[0].url, 'https://example.invalid').searchParams.get('vipVenueId'), id(20));
    for (const { url, options } of photos()) {
      const query = new URL(url, 'https://example.invalid').searchParams;
      assert.equal(query.get('vipVenueId'), id(20));
      assert.equal(url.split('?')[0], '/api/internal/photo-row/' + profile.id);
      assert.equal(options.priority, 'high');
      assert.equal(options.headers.authorization, 'Bearer test-venue-session');
      assert.equal(options.cache, 'no-store');
    }
    assert.deepEqual(f.opens, []);
    assert.equal(f.bridge.profile(), null);
  } finally { release(); }
  await Promise.all([warm, opening]);
  assert.equal(photos().length, 1);
  assert.equal(avatars().length, 1, 'the authorized crop is reused');
  assert.deepEqual(Array.from(f.bridge.profile().galleryPhotoUrls), ['blob:authorized-2', 'blob:authorized-3']);
  assert.deepEqual(Array.from(f.bridge.profile().galleryPhotoIds), [id(2), id(3)]);
  f.bridge.closeInternalProfileFrame();
});

test('a missing VIP thumbnail retries individually without delaying the first available photo or reopening', async () => {
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile },
    mediaGate: url => url.includes('/photo/' + id(3)) ? delayed : null });
  const fetch = f.context.fetch;
  f.context.fetch = async (url, options) => {
    const response = await fetch(url, options);
    return { ...response, formData: async () => new Map([[id(2), {}]]) };
  };
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20),
  } }));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.opens, [profile.id]);
    const reads = f.fetches.filter(item => item.url.startsWith('/api/internal/photo/'));
    assert.deepEqual(reads.map(item => item.url.split('?')[0]), ['/api/internal/photo/' + id(3)]);
    assert.deepEqual(Array.from(f.bridge.profile().galleryPhotoIds), [id(2)], 'the ready tile paints without a timer or its neighbor');
  } finally { release(); await opening; }
  assert.deepEqual(Array.from(f.bridge.profile().galleryPhotoIds), [id(2), id(3)]);
  assert.deepEqual(f.opens, [profile.id]);
  f.bridge.closeInternalProfileFrame();
});

test('VIP video posters load during a slow photo request and only playback fetches the clip', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile },
    mediaGate: url => url.startsWith('/api/internal/photo/') ? gate : null });
  const opening = f.bridge.openPublicProfileMessage(f.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, vipVenueId: id(20), previewPhotoIds: [id(2)],
  } }));
  const downloads = () => f.fetches.filter(item => item.url.startsWith('/api/internal/video/'));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.opens, [profile.id]);
    const [clip] = f.bridge.profile().internalVideos;
    assert.equal(clip.posterUrl, 'blob:protected-media');
    assert.equal(downloads().length, 0);
    let played = 0;
    const video = { dataset: {}, profileLoadUrl: clip.loadVideoUrl, muted: true, setAttribute() {}, play: async () => { played++; } };
    f.context.activeProfileTvViewerVideo = () => video;
    f.context.attachDeferredVideoSource = node => assert.equal(node.dataset.videoUrl, 'blob:protected-media');
    vm.runInNewContext(modalSource.slice(modalSource.indexOf('    async function playProfileTvViewerVideo('),
      modalSource.indexOf('    function showRelativeProfileTvVideo(')), f.context);
    await f.context.playProfileTvViewerVideo(video);
    assert.equal(played, 1);
    assert.equal(await clip.loadVideoUrl(), 'blob:protected-media');
    assert.equal(downloads().length, 1);
    f.bridge.closeInternalProfileFrame();
    assert.equal(await clip.loadVideoUrl(), '');
    assert.equal(downloads().length, 1);
  } finally { release(); await opening; }
  assert.equal(f.bridge.profile(), null);
});

test('switching VIP cards cancels previous photo requests and respects data saver', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile },
    mediaGate: url => /^\/api\/internal\/(?:avatar|photo)\//.test(url) ? gate : null });
  try {
    await f.bridge.requestVipProfile(profile.id, id(20), [id(2)]);
    const photo = f.fetches.find(item => item.url.startsWith('/api/internal/photo/'));
    const avatar = f.fetches.find(item => item.url.startsWith('/api/internal/avatar/'));
    assert.equal(photo.options.signal.aborted, false);
    assert.equal(avatar.options.signal.aborted, false);
    f.context.window.navigator = { connection: { saveData: true } };
    await assert.rejects(f.bridge.requestVipProfile(id(7), id(20), [id(8)]), /Profile unavailable/);
    assert.equal(photo.options.signal.aborted, true);
    assert.equal(avatar.options.signal.aborted, true);
    assert.equal(f.fetches.filter(item => item.url.startsWith('/api/internal/avatar/')).length, 1);
    assert.equal(f.fetches.filter(item => item.url.startsWith('/api/internal/photo/')).length, 1);
  } finally { release(); f.bridge.closeInternalProfileFrame(); }
});

test('the guest summary reserves the city line until the full profile fills it in without reopening', async () => {
  const f = fixture();
  const city = { style: {} };
  f.context.document.getElementById = id => id === 'modalCity' ? city : null;
  const summary = f.event();
  summary.data.profile = { ...profile, summaryOnly: true, city: '' };
  await f.bridge.openInternalProfileMessage(summary);
  assert.equal(f.messages.length, 0, 'a table summary never reveals a partial profile');
  assert.equal(city.style.visibility, 'hidden');
  for (const count of [f.context.modalMediaPhotoCount, f.context.modalMediaTvCount]) {
    assert.equal(count.hidden, false);
    assert.equal(count.textContent, "…");
  }
  assert.ok(!city.hidden);
  await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(city.style.visibility, '');
  assert.equal(city.textContent, profile.city);
  assert.equal(f.opens.length, 1);
});

for (const staff of [true, false]) test(`${staff ? 'club staff' : 'internal guest'} keeps the selected card photo visible while the full images load`, async () => {
  const f = fixture({ staff });
  const initials = { textContent: 'SD' };
  const avatar = { classList: { add() {} }, style: { setProperty() {} }, querySelector: () => initials };
  f.context.document.getElementById = id => id === 'modalProfileAvatar' ? avatar : null;
  const photo = staff ? 'blob:https://example.invalid/card' : 'https://example.invalid/api/internal/photo/first?width=320';
  const event = f.event();
  const crop = 'https://example.invalid/crop.jpg';
  event.data.profile = { ...profile, initialPhotoUrl: photo, initialAvatarUrl: crop };
  const opening = f.bridge.openInternalProfileMessage(event);
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
  assert.equal(f.body.style.values['--profile-opening-photo'], `url('${photo}')`);
  assert.equal(avatar.style.backgroundImage, staff ? `url('${crop}')` : undefined);
  assert.equal(avatar.style.visibility, staff ? '' : 'hidden');
  await opening;
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
  assert.equal(f.opens.length, 1);
  const saved = `url('${f.bridge.profile().avatarPhotoUrl}')`;
  assert.equal(avatar.style.backgroundImage, staff ? `${saved}, url('${crop}')` : saved);
  assert.equal(initials.textContent, '');
  assert.equal(f.body.style.values['--profile-opening-photo'], `url('${photo}')`);
  f.bridge.closeInternalProfileFrame();
  assert.equal(avatar.style.backgroundImage, '');
  assert.equal(f.body.style.values['--profile-opening-photo'], undefined);
});

for (const result of ['ready', 'late', 'close', 'failed']) test('staff keeps the approved crop until the protected avatar settles: ' + result, async () => {
  const f = fixture({ staff: true });
  const crop = 'https://example.invalid/approved-crop.jpg';
  let release;
  const saved = new Promise(resolve => { release = resolve; });
  const avatar = { dataset: {}, classList: { add() {}, remove() {} }, style: {
    setProperty() {}, removeProperty(key) { if (key === 'background-image') this.backgroundImage = ''; },
  }, querySelector() {} };
  f.context.document.getElementById = name => name === 'modalProfileAvatar' ? avatar : null;
  f.context.window.Image = class {
    async decode() {
      if (this.src === crop) return;
      await saved;
      if (result === 'failed') throw new Error('unavailable');
    }
  };
  const event = f.event();
  event.data.profile = { ...profile, initialAvatarUrl: crop, photos: [], videos: [] };
  const opening = f.bridge.openInternalProfileMessage(event);
  try {
    assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
    assert.equal(avatar.style.backgroundImage, `url('${crop}')`);
    if (result === 'late') {
      await new Promise(resolve => setImmediate(resolve));
      await f.bridge.openInternalProfileMessage(event);
      assert.equal(f.messages.length, 1, 'repeat messages cannot replay the entrance');
      assert.equal(avatar.style.visibility, '');
    }
    if (result === 'close') f.bridge.closeInternalProfileFrame();
  } finally { release(); await opening; }
  assert.deepEqual(f.messages.map(([message]) => message.type), ['mydancr:internal-profile-shown', ...(result === 'close' ? ['mydancr:internal-profile-close'] : [])]);
  if (result === 'close') assert.equal(avatar.style.backgroundImage, '');
  else if (result === 'failed') assert.equal(avatar.style.backgroundImage, `url('${crop}')`);
  else assert.match(avatar.style.backgroundImage, /^url\('blob:protected-media'\)/);
});

test('staff keeps the approved preview during a roster refresh but drops it on avatar replacement', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, mediaGate: path => path.includes('/avatar/') ? gate : null });
  const avatar = { classList: { add() {}, remove() {} }, style: {
    setProperty() {}, removeProperty(key) { if (key === 'background-image') this.backgroundImage = ''; },
  }, querySelector() {} };
  f.context.document.getElementById = name => name === 'modalProfileAvatar' ? avatar : null;
  const crop = 'https://example.invalid/current-crop.jpg';
  f.context.window.Image = class {
    async decode() { if (this.src !== crop) throw new Error('protected crop unavailable'); }
  };
  const event = f.event();
  event.data.profile = { ...profile, initialAvatarUrl: crop };
  const opening = f.bridge.openInternalProfileMessage(event);
  await new Promise(resolve => setImmediate(resolve));
  event.data.profile = { ...event.data.profile, stage_name: 'Updated dancer' };
  const refresh = f.bridge.openInternalProfileMessage(event);
  assert.equal(avatar.style.backgroundImage, `url('${crop}')`);
  release();
  await Promise.all([opening, refresh]);
  assert.equal(avatar.style.backgroundImage, `url('${crop}')`, 'a failed replacement cannot blank the valid preview');
  event.data.profile = { ...event.data.profile, avatarRevision: 'new avatar' };
  const update = f.bridge.openInternalProfileMessage(event);
  assert.equal(avatar.style.backgroundImage, '');
  await update;
  assert.doesNotMatch(avatar.style.backgroundImage, /current-crop/);
});

for (const result of ['ready', 'failed', 'closed']) test('staff avatar stays independent of the main photo during decode: ' + result, async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true });
  const avatar = { classList: { add() {} }, style: { setProperty() {} }, querySelector() {} };
  f.context.document.getElementById = name => name === 'modalProfileAvatar' ? avatar : null;
  // Hold the crop after its download. The main photo is free to paint first.
  f.context.window.Image = class {
    async decode() {
      await gate;
      if (result === 'failed') throw new Error('Invalid image');
    }
  };
  const opening = f.bridge.openInternalProfileMessage(f.event());
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.bridge.profile().mainPhotoUrl, 'blob:protected-media');
    assert.equal(avatar.style.visibility, 'hidden');
    assert.equal(avatar.style.backgroundImage, undefined);
    if (result === 'closed') f.bridge.closeInternalProfileFrame();
  } finally { release(); await opening; }
  assert.equal(avatar.style.visibility, '');
  if (result === 'closed') assert.equal(avatar.style.backgroundImage, '');
  else {
    assert.equal(f.bridge.profile().avatarPhotoUrl, result === 'failed' ? '' : 'blob:protected-media');
    assert.equal(avatar.style.backgroundImage, "url('blob:protected-media')");
    f.bridge.closeInternalProfileFrame();
  }
});

test('a withdrawn photo and replaced avatar cannot linger under a new avatar on roster refresh', async () => {
  const f = fixture();
  const avatar = { classList: { add() {}, remove() {} }, style: {
    setProperty() {}, removeProperty(key) { if (key === 'background-image') this.backgroundImage = ''; },
  }, querySelector: () => null };
  f.context.document.getElementById = key => key === 'modalProfileAvatar' ? avatar : null;
  const event = f.event();
  event.data.profile = { ...profile, initialPhotoUrl: 'https://example.invalid/first' };
  await f.bridge.openInternalProfileMessage(event);
  assert.match(avatar.style.backgroundImage, /revision=revision/);
  assert.doesNotMatch(avatar.style.backgroundImage, /example.invalid\/first/);
  event.data.profile = { ...profile, photos: [], avatarRevision: 'replacement' };
  const refresh = f.bridge.openInternalProfileMessage(event);
  assert.equal(avatar.style.backgroundImage, '');
  await refresh;
  assert.match(avatar.style.backgroundImage, /revision=replacement/);
  assert.doesNotMatch(avatar.style.backgroundImage, /first|revision=revision/);
});

for (const vip of [true, false]) test(`a ${vip ? 'VIP' : 'staff'} tap before the grid image loads reserves the avatar until the photo succeeds or both sources fail`, async () => {
  for (const mediaFailure of [false, true]) {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const f = fixture({ staff: true, mediaFailure, mediaGate: url => {
      if (url.startsWith('/api/internal/avatar/')) throw new Error('No dedicated avatar');
      return pending;
    } });
    const initials = { textContent: 'SD' };
    const avatar = { classList: { add() {} }, style: { setProperty() {} }, querySelector: () => initials };
    f.context.document.getElementById = id => id === 'modalProfileAvatar' ? avatar : null;
    const event = f.event();
    if (vip) event.data.vipVenueId = id(20);
    const opening = f.bridge.openInternalProfileMessage(event);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.opens, [profile.id], 'the media cannot block opening');
    assert.equal(avatar.style.visibility, 'hidden');
    release(); await opening;
    assert.equal(avatar.style.visibility, '');
    assert.equal(initials.textContent, mediaFailure ? 'SD' : '');
    if (!mediaFailure) assert.equal(avatar.style.backgroundImage, "url('blob:protected-media')");
    f.bridge.closeInternalProfileFrame();
  }
});

test('VIP prefetch cannot reuse another session or club, and a late closed response cannot open', async () => {
  const f = fixture({ generic: true, staff: true, publicPayload: { ok: true, profile } });
  await f.bridge.requestVipProfile(profile.id, id(20));
  f.context.authSession = { accessToken: 'another-session' };
  await f.bridge.requestVipProfile(profile.id, id(20));
  assert.equal(f.fetches.length, 2);
  assert.equal(f.fetches[1].options.headers.authorization, 'Bearer another-session');
  await f.bridge.requestVipProfile(profile.id, id(21));
  assert.equal(f.fetches.length, 3);
  await assert.rejects(f.bridge.requestVipProfile(profile.id, 'invalid-venue'));
  assert.equal(f.fetches.length, 3);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const late = fixture({ generic: true, staff: true, mediaGate: () => pending, publicPayload: { ok: true, profile } });
  const opening = late.bridge.openPublicProfileMessage(late.event({ data: {
    type: 'mydancr:public-profile-open', profileId: profile.id, slug: profile.slug, vipVenueId: id(20),
  } }));
  const rejected = assert.rejects(opening, /Profile unavailable/);
  late.bridge.closeInternalProfileFrame();
  assert.equal(late.fetches[0].options.signal.aborted, true);
  release(); await rejected;
  assert.equal(late.opens.length, 0);
});

test('pending approved photos show a loading state, not an inaccurate no-photos message', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, mediaGate: () => pending });
  const empty = { hidden: false, textContent: '' }, portraitEmpty = { style: {} };
  f.context.document.querySelector = selector => selector.includes('profile-featured-empty') ? portraitEmpty : null;
  f.context.document.getElementById = id => id === 'modalMediaEmpty' ? empty : null;
  const opening = f.bridge.openInternalProfileMessage(f.event());
  assert.equal(portraitEmpty.style.visibility, 'hidden');
  assert.equal(empty.hidden, false);
  assert.equal(empty.textContent, 'Loading photos…');
  release(); await opening;
  assert.equal(empty.hidden, true);
  assert.equal(portraitEmpty.style.visibility, '');
  for (const url of ['javascript:alert(1)', 'blob:https://foreign.invalid/photo', '/api/internal/avatar/private']) {
    assert.equal(f.bridge.profileInitialPhotoUrl(url), '', 'only safe display-ready image URLs can be handed off');
  }
});
test('staff and guest profiles carry club identity for scoped themes without trusting saved colors', async () => {
  for (const staff of [true, false]) {
    const f = fixture({ staff });
    const event = f.event(); event.data.profile = { ...profile, venueSlug: 'talk-of-the-town', internalAccent: '#c99842' };
    await f.bridge.openInternalProfileMessage(event);
    const viewed = f.bridge.profile();
    const modal = { dataset: { venueBrand: 'talk-of-the-town' }, querySelector: () => null };
    vm.runInNewContext(modalIdentity + '\nopenProfileModal("selected");', {
      citySelect: { value: profile.city }, findProfile: () => viewed, profileModal: modal, modalGallery: f.context.modalGallery,
    });
    assert.equal(modal.dataset.venueBrand, staff ? '' : 'talk-of-the-town');
    assert.equal(viewed.venueSlug, 'talk-of-the-town', 'Changing colors must preserve the actual club identity');
    assert.equal(f.body.dataset.internalVenueBrand, 'talk-of-the-town');
    assert.equal(viewed.submittedPhotos.length, profile.photos.length);
    assert.equal(viewed.internalVideos.length, profile.videos.length);
    assert.equal(viewed.socials.instagram, profile.socialLinks[0].url);
    assert.equal(f.body.dataset.venueGuestColor, undefined);
    assert.equal(f.body.style.values['--venue-guest-accent'], undefined);
    assert.equal(f.body.style.values['--venue-guest-on-accent'], undefined);
    await f.bridge.openInternalProfileMessage(f.event());
    assert.equal(f.body.dataset.internalVenueBrand, '', 'A different profile must not retain Rhino branding');
    assert.equal(f.body.dataset.venueGuestColor, undefined);
    assert.equal(f.body.style.values['--venue-guest-accent'], undefined);
    event.data.profile = { ...profile, internalAccent: 'red;display:none' };
    await f.bridge.openInternalProfileMessage(event);
    assert.equal(f.body.dataset.venueGuestColor, undefined);
    f.bridge.closeInternalProfileFrame();
    assert.equal(f.body.dataset.internalVenueBrand, undefined);
  }
});

test('Internal opens the exact discovery viewer with canonical identity, gallery, videos and socials', async () => {
  const f = fixture(), before = JSON.stringify(f.market);
  await f.bridge.openInternalProfileMessage(f.event());
  assert.deepEqual(f.opens, [id(1)]);
  const viewed = f.bridge.profile();
  assert.equal(viewed.slug, profile.slug); assert.equal(viewed.name, profile.stage_name);
  assert.equal(viewed.followerCount, 9); assert.equal(viewed.goingCount, 2);
  assert.equal(viewed.submittedPhotos.length, 2); assert.equal(viewed.internalVideos.length, 1);
  assert.equal(viewed.internalVideos[0].durationSeconds, 12);
  const poster = new URL(viewed.internalVideos[0].posterUrl);
  assert.equal(poster.origin, 'https://example.invalid');
  assert.equal(poster.pathname, '/api/internal/video-poster/' + id(4));
  assert.equal(poster.searchParams.get('token'), id(9));
  assert.equal(viewed.socials.instagram, profile.socialLinks[0].url);
  assert.match(viewed.mainPhotoUrl, /\/api\/internal\/photo\//);
  assert.match(viewed.mainPhotoUrl, /^https:\/\/example\.invalid\//, 'The shared media sanitizer accepts absolute scoped URLs');
  assert.match(viewed.mainPhotoSrcSet, /width=320[^ ]* 320w, .*width=640[^ ]* 640w, .*width=1280[^ ]* 1280w/);
  assert.equal(viewed.avatarPhotoSrcSet, '');
  assert.equal(viewed.activeDeal, null); assert.equal(viewed.activeDeals.length, 0);
  assert.equal(JSON.stringify(f.market), before, 'Private context never changes discovery');
  assert.equal(viewed.hidden, true);
});
test('Internal-only dancers open through the same viewer without joining public discovery', async () => {
  const f=fixture({external:false}); await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.opens.length,1); assert.equal(f.market.dancers.length,0);
  assert.equal(f.bridge.internalProfileMatches(id(1)).name, profile.stage_name);
  assert.equal(f.bridge.profile().metricsUnavailable,true);
});

test('a club in another city opens in its own city without loading a public directory', async () => {
  const f = fixture(), event = f.event();
  event.data.profile = { ...profile, city: 'Austin', slug: '' };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.bridge.profile().city, 'Austin');
  assert.equal(f.context.citySelect.value, 'Austin');
  assert.equal(f.context.markets.Austin.dancers.length, 0);
  assert.equal(f.fetches.length, 0);
});

test('only the selected profile public metrics load, without exposing its club token', async () => {
  const f = fixture({ external: false }), requests = [];
  f.context.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => ({ profile: { id: profile.id, followerCount: 17, profileViewsToday: 42, metricsUnavailable: false } }) };
  };
  await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/api/public/dancers/synthetic-dancer');
  assert.equal(requests[0].options.priority, 'high');
  assert.doesNotMatch(JSON.stringify(requests), /token|authorization/);
  assert.equal(f.bridge.profile().followerCount, 17);
  assert.equal(f.bridge.profile().profileViewsToday, 42);
  assert.equal(f.opens.length, 1);
  assert.equal(f.market.dancers.length, 0);
});
test('wrong origin, unrelated frame, or wrong dancer messages are ignored', async () => {
  const f=fixture();
  await f.bridge.openInternalProfileMessage(f.event({origin:'https://untrusted.invalid'}));
  await f.bridge.openInternalProfileMessage(f.event({source:{}}));
  await f.bridge.openInternalProfileMessage(f.event({data:{type:'mydancr:internal-profile-open',profile:{...profile,id:id(99)}}}));
  assert.equal(f.opens.length,0);
});
test('unchanged roster refreshes preserve the open photo/video viewer', async () => {
  const f=fixture(); await f.bridge.openInternalProfileMessage(f.event()); await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.opens.length,1);
});

test('changed likes, names and working status update without reopening or resetting the gallery', async () => {
  const f = fixture();
  await f.bridge.openInternalProfileMessage(f.event());
  f.context.modalGallery.profileVisiblePhotoCount = 30;
  const updated = f.event();
  updated.data.profile = { ...profile, stage_name: 'Updated name', workingUntil: null, requestsTonight: 8,
    photos: profile.photos.map(photo => ({ ...photo, like_count: 10 })) };
  await f.bridge.openInternalProfileMessage(updated);
  assert.equal(f.opens.length, 1, 'No openProfileModal call that resets tabs, playback and scroll');
  assert.equal(f.bridge.profile().name, 'Updated name');
  assert.equal(f.bridge.profile().scheduled, false);
  assert.equal(f.bridge.profile().requestsTonight, 8);
  assert.equal(f.bridge.profile().submittedPhotos[0].likeCount, 10);
  assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()), /disabled/);
});

test('the shared viewer warms its code without fetching dancer data and respects limited connections', () => {
  for (const allowed of [true, false]) {
    const f = fixture();
    const features = [];
    f.context.canWarmAdjacentVideo = () => allowed;
    f.context.loadLiveShellFeature = async name => { features.push(name); };
    f.context.loadShellStyles = async () => {};
    f.context.document.addEventListener = () => {};
    f.context.initializeInternalProfileFrame();
    assert.deepEqual(features, allowed ? ['profile'] : []);
    assert.equal(f.fetches.length, 0);
  }
});

test('a burst of guest photos updates the gallery together and never repaints after close', async () => {
  const f = fixture(), frames = [], paints = [];
  f.context.window.requestAnimationFrame = fn => frames.push(fn);
  f.context.renderProfileMediaLibrary = () => paints.push(f.bridge.profile().submittedPhotos.length);
  const photos = Array.from({ length: 30 }, (_, i) => ({ id: id(10 + i), is_primary: i === 0 }));
  const event = f.event();
  event.data.profile = { ...profile, photos };
  await f.bridge.openInternalProfileMessage(event);
  assert.deepEqual(paints, [0, 30]);
  assert.deepEqual(Array.from(f.bridge.profile().galleryPhotoIds), photos.map(photo => photo.id));
  f.bridge.closeInternalProfileFrame();
  frames.forEach(run => run());
  assert.deepEqual(paints, [0, 30]);
});

test('private galleries prioritize the main portrait and stop queued downloads on close', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, mediaGate: () => pending });
  const event = f.event();
  const photos = Array.from({ length: 30 }, (_, i) => ({ id: id(10 + i), is_primary: i === 29 }));
  event.data.profile = { ...profile, photos };
  const opening = f.bridge.openInternalProfileMessage(event);
  const downloads = () => f.fetches.filter(item => item.url.startsWith('/api/internal/photo/'));
  try {
    assert.equal(downloads().length, 4);
    assert.ok(downloads()[0].url.includes(photos[29].id));
    assert.equal(f.opens.length, 1);
    f.bridge.closeInternalProfileFrame();
  } finally { release(); await opening; }
  assert.equal(downloads().length, 4);
});

test('staff fills the first photo row in place and never downloads video files on open', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, mediaGate: url => [id(3), id(4)].some(id => new URL(url, 'https://example.invalid').pathname.endsWith(id)) ? gate : undefined });
  const opening = f.bridge.openInternalProfileMessage(f.event());
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.opens, [profile.id]);
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
  assert.deepEqual(Array.from(f.context.modalGallery.profilePendingPhotoIds), [id(2), id(3)]);
  assert.equal(f.bridge.profile().submittedPhotos.length, 1);
  assert.equal(f.bridge.profile().internalVideos.length, 1, 'clip metadata is available before its poster');
  assert.equal(f.bridge.profile().internalVideos[0].posterUrl, '');
  assert.equal(f.fetches.some(item => item.url.startsWith('/api/internal/video/')), false);
  release(); await opening;
  assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-shown');
  assert.equal(f.messages.at(-1)[0].profileId, profile.id);
  assert.equal(f.bridge.profile().submittedPhotos.length, 2);
  assert.equal(f.bridge.profile().internalVideos.length, 1);
  assert.equal(f.bridge.profile().internalVideos[0].posterUrl, 'blob:protected-media');
  assert.equal(f.opens.length, 1, 'Appending media must not reopen the profile');
});

for (const delayed of ['avatar', 'main', 'gallery']) test(`a slow ${delayed} loads independently of the other profile images`, async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const path = delayed === 'avatar' ? `/avatar/${profile.id}` : `/photo/${id(delayed === 'main' ? 2 : 3)}`;
  const f = fixture({ staff: true, mediaGate: url => new URL(url, 'https://example.invalid').pathname.endsWith(path) ? gate : undefined });
  const avatar = { classList: { add() {} }, style: { setProperty() {} }, querySelector() { return null; } };
  f.context.document.getElementById = id => id === 'modalProfileAvatar' ? avatar : null;
  f.context.safeCssUrl = value => value;
  let paintedMain = '';
  f.context.setProfileMainPhoto = url => { paintedMain = url; };
  const opening = f.bridge.openInternalProfileMessage(f.event());
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.opens.length, 1);
    if (delayed !== 'avatar') assert.equal(avatar.style.backgroundImage, "url('blob:protected-media')");
    else assert.equal(avatar.style.visibility, 'hidden', 'the faster portrait cannot fill the avatar');
    if (delayed !== 'main') assert.equal(paintedMain, 'blob:protected-media');
    if (delayed !== 'gallery') assert.ok(f.bridge.profile().submittedPhotos.some(photo => photo.id === id(3)));
    assert.equal(f.fetches.some(item => item.url.startsWith('/api/internal/video/')), false, 'video downloads cannot compete with pending images');
  } finally { release(); await opening; }
  assert.equal(f.bridge.profile().submittedPhotos.length, 2);
});

test('an empty approved gallery clears previously displayed photos during refresh', async () => {
  const f = fixture(); await f.bridge.openInternalProfileMessage(f.event());
  let main;
  f.context.setProfileMainPhoto = url => { main = url; };
  const event = f.event(); event.data.profile = { ...profile, photos: [], videos: [] };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.bridge.profile().submittedPhotos.length, 0);
  assert.equal(f.context.modalGallery.profilePhotoItems.length, 0);
  assert.equal(main, '');
});

test('guest thumbnails use small protected variants and retain larger scrolling-photo candidates', async () => {
  const f = fixture(); await f.bridge.openInternalProfileMessage(f.event()); loadRealGallery(f.context);
  const viewed = f.bridge.profile();
  for (const photo of viewed.submittedPhotos) {
    assert.equal(new URL(photo.imageUrl).searchParams.get('width'), '640');
    const candidates = photo.imageSrcSet.split(', ').map(candidate => candidate.split(' ')[0]);
    assert.deepEqual(candidates.map(url => new URL(url).searchParams.get('width')), ['320', '640', '1280']);
    assert.ok(candidates.every(url => new URL(url).searchParams.get('token') === id(9)));
  }
  const markup = f.context.galleryMarkup(viewed, 0);
  assert.match(markup, /src="[^" ]*width=320/);
  assert.match(markup, /srcset="[^" ]*width=320/);
  assert.ok(!f.fetches.some(item => item.url.startsWith('/api/internal/')), 'guest photos stream through native image requests');
});

test('closing aborts private downloads and a late result cannot repopulate the reusable viewer', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, generic: true, mediaGate: () => gate });
  const opening = f.bridge.openInternalProfileMessage(f.event());
  await new Promise(resolve => setImmediate(resolve));
  f.bridge.closeInternalProfileFrame();
  assert.ok(f.fetches.every(request => request.options.signal.aborted));
  release(); await opening;
  assert.equal(f.bridge.profile(), null);
  assert.equal(f.opens.length, 1, "late media cannot reopen the closed viewer");
  await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.bridge.profile().id, profile.id);
  assert.equal(f.opens.length, 2);
  const next = f.event(); next.data.profile = { ...profile, id: id(5), slug: '' };
  await f.bridge.openInternalProfileMessage(next);
  assert.equal(f.bridge.profile().id, id(5));
  assert.equal(f.bridge.internalProfileMatches(profile.id), null);
  assert.deepEqual(f.opens, [profile.id, profile.id, id(5)]);
});

test('the reusable viewer still requires its same-origin parent and a valid dancer ID', async () => {
  const f = fixture({ generic: true });
  await f.bridge.openInternalProfileMessage(f.event({ origin: 'https://foreign.invalid' }));
  await f.bridge.openInternalProfileMessage(f.event({ source: {} }));
  const invalid = f.event(); invalid.data.profile = { ...profile, id: 'invalid' };
  await f.bridge.openInternalProfileMessage(invalid);
  assert.equal(f.opens.length, 0);
});
test('staff media uses authenticated requests and blob URLs without exposing storage links', async () => {
  const f=fixture({staff:true}); await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.fetches.length,4);
  assert.equal(await f.bridge.profile().internalVideos[0].loadVideoUrl(), 'blob:protected-media');
  assert.equal(f.fetches.length,5);
  assert.ok(f.fetches.every(item=>item.options.headers.authorization==='Bearer test-venue-session' && item.options.cache==='no-store'));
  assert.ok(f.fetches.every(item=>!item.url.includes('token=')));
  assert.equal(f.bridge.profile().mainPhotoUrl,'blob:protected-media');
  assert.equal(f.bridge.profile().internalVideos[0].posterUrl,'blob:protected-media');
  assert.ok(f.fetches.some(item => item.url === '/api/internal/video-poster/' + id(4)));
});

test('a private gallery uses the Home page controls while an expanded photo stays selected', async () => {
  const f = fixture({ staff: true });
  const event = f.event();
  event.data.profile = { ...profile,
    photos: Array.from({ length: 26 }, (_, i) => ({ id: id(i + 10), is_primary: i === 0 })),
    videos: Array.from({ length: 14 }, (_, i) => ({ ...profile.videos[0], id: id(i + 50) })) };
  await f.bridge.openInternalProfileMessage(event);
  const gallery = f.context.modalGallery;
  const photos = () => f.fetches.filter(item => item.url.includes('/photo/'));
  const posters = () => f.fetches.filter(item => item.url.includes('/video-poster/'));
  const active = gallery.profilePhotoItems[10].id;
  const viewer = { hidden: false, dataset: { publicDancerId: '', profilePhotoIndex: '10' } };
  gallery.dataset.profileMediaProfile = profile.id;
  const updates = [];
  Object.assign(f.context, {
    profileModal: { scrollTop: 500 }, profileMediaSentinel: () => ({}),
    renderProfilePhotoViewerSlides() { updates.push(gallery.profilePhotoItems.length); },
    syncProfilePhotoViewerPosition(index) { assert.equal(gallery.profilePhotoItems[index].id, active); },
  });
  f.context.document.getElementById = name => name === 'profilePhotoViewer' ? viewer : null;
  const library = readFileSync(new URL('../src/live-shell/app/12-sync-profile-photo-viewer-window.js', import.meta.url), 'utf8');
  for (const name of ['profileMediaHasMore', 'appendNextProfileMediaBatch']) {
    vm.runInNewContext(library.match(new RegExp('    function ' + name + '\\([^]*?\\n    \\}'))[0], f.context);
  }
  assert.equal(photos().length, 12);
  f.context.appendNextProfileMediaBatch('photo');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(photos().length, 24);
  assert.equal(updates.at(-1), 24);
  assert.equal(gallery.profilePendingPhotoIds.length, 26);
  f.context.appendNextProfileMediaBatch('photo');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(new Set(photos().map(request => request.url)).size, 26);
  assert.equal(photos().length, 26);
  assert.equal(gallery.profilePendingPhotoIds, null);
  assert.equal(updates.at(-1), 26);
  assert.equal(posters().length, 6);
  await gallery.loadRemainingPosters();
  assert.equal(posters().length, 12);
  f.context.appendNextProfileMediaBatch('video');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(posters().length, 14);
  assert.equal(gallery.loadRemainingPosters, null);
  f.bridge.closeInternalProfileFrame();
});

test('a failed private photo does not strand the last tile below the initial page', async () => {
  const f = fixture({ staff: true });
  const event = f.event();
  event.data.profile = { ...profile, videos: [],
    photos: Array.from({ length: 13 }, (_, i) => ({ id: id(i + 10), is_primary: i === 0 })) };
  const fetch = f.context.fetch;
  f.context.fetch = (url, options) => url.startsWith('/api/internal/photo/' + id(11))
    ? Promise.resolve({ ok: false, status: 404 }) : fetch(url, options);
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.context.modalGallery.profilePhotoItems.length, 12);
  assert.equal(f.context.modalGallery.profilePhotoItems.at(-1).id, id(22));
  assert.equal(f.context.modalGallery.profilePendingPhotoIds, null);
  assert.equal(f.context.modalGallery.loadPhotoPage, null);
  f.bridge.closeInternalProfileFrame();
});

test('staff and VIP poster workers match Home’s six eager posters, with no video downloads or stale work', async () => {
  for (const close of [false, true]) {
    const f = fixture({ staff: true });
    const event = f.event();
    event.data.profile = { ...profile,
      photos: Array.from({ length: 14 }, (_, i) => ({ id: id(i + 10), is_primary: i === 0 })),
      videos: Array.from({ length: 9 }, (_, i) => ({ ...profile.videos[0], id: id(i + 50), is_pinned: i === 8 })) };
    await f.bridge.openInternalProfileMessage(event);
    const photos = f.fetches.filter(item => item.url.includes('/photo/'));
    assert.equal(photos.length, 12);
    assert.equal(f.context.modalGallery.profilePendingPhotoIds.length, 14);
    const morePhotos = f.context.modalGallery.loadPhotoPage;
    for (const [index, photo] of photos.entries()) {
      assert.equal(photo.options.priority, index < 3 ? 'high' : index < 6 ? 'auto' : 'low');
    }
    const posters = () => f.fetches.filter(item => item.url.includes('/video-poster/'));
    assert.equal(posters().length, 6);
    assert.ok(posters()[0].url.includes(id(58)), 'pinned clip loads first');
    const more = f.context.modalGallery.loadRemainingPosters;
    if (close) f.bridge.closeInternalProfileFrame();
    await Promise.all([more(), morePhotos(14)]);
    assert.equal(f.fetches.filter(item => item.url.includes('/photo/')).length, close ? 12 : 14);
    assert.equal(f.context.modalGallery.profilePendingPhotoIds, null);
    assert.equal(f.context.modalGallery.loadPhotoPage, null);
    assert.equal(posters().length, close ? 6 : 9);
    assert.ok(posters().every(item => item.options.priority === 'low'));
    assert.ok(!f.fetches.some(item => item.url.startsWith('/api/internal/video/')));
    assert.equal(f.context.modalGallery.loadRemainingPosters, null);
  }
});

test('an already expanded media card receives the protected crop in place and ignores another dancer', async () => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const f = fixture({ staff: true, mediaGate: url => url.includes('/avatar/') && waiting });
  const avatar = { classList: { add() {} }, style: { setProperty() {} }, querySelector() {} };
  f.context.document.getElementById = name => name === 'modalProfileAvatar' ? avatar : null;
  const face = { style: {}, getAttribute(name) { return this[name]; }, remove() { delete this.src; } };
  const border = { querySelector: () => face };
  const slot = { dataset: { profileMediaAvatar: profile.id }, style: {}, querySelector: () => border };
  const other = { dataset: { profileMediaAvatar: id(77) }, querySelector: () => assert.fail('wrong dancer') };
  f.context.document.querySelectorAll = selector => selector === '[data-profile-media-avatar]' ? [slot, other] : [];
  const event = f.event();
  event.data.profile = { ...profile, avatarPhotoFocalX: 0, avatarPhotoFocalY: 19 };
  const opening = f.bridge.openInternalProfileMessage(event);
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(slot.style.visibility, 'hidden');
    assert.equal(face.src, undefined);
  } finally { release(); await opening; }
  assert.equal(face.src, f.bridge.profile().avatarPhotoUrl);
  assert.equal(face.style.objectPosition, '0% 19%');
  assert.equal(slot.style.visibility, '');
});

test('a pin or like refresh keeps an authorized poster painted, and withdrawal clears it', async () => {
  const f = fixture({ staff: true });
  await f.bridge.openInternalProfileMessage(f.event());
  const refreshed = f.event();
  const video = { ...profile.videos[0], is_pinned: true, like_count: 8 };
  refreshed.data.profile = { ...profile, videos: [video] };
  const updating = f.bridge.openInternalProfileMessage(refreshed);
  assert.equal(f.context.modalGallery.profileTvVideos[0].posterUrl, 'blob:protected-media');
  assert.equal(f.context.modalGallery.profileTvVideos[0].likeCount, 8);
  await updating;
  refreshed.data.profile.videos = [{ ...video, has_poster: false }];
  await f.bridge.openInternalProfileMessage(refreshed);
  assert.equal(f.context.modalGallery.profileTvVideos[0].posterUrl, '');
});

test('a guest card with no gallery photos opens its video-only library when the full list arrives', async () => {
  const f = fixture();
  const event = f.event();
  f.context.modalGallery.dataset.mediaTab = 'photo';
  f.context.setProfileMediaTab = tab => { f.context.modalGallery.dataset.mediaTab = tab; };
  event.data.profile = { ...profile, photos: [], videos: [], summaryOnly: true };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.context.modalGallery.dataset.mediaTab, 'photo');
  event.data.profile = { ...profile, photos: [] };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.context.modalGallery.dataset.mediaTab, 'video');
  event.data.profile = { ...profile, videos: [] };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.context.modalGallery.dataset.mediaTab, 'photo');
});

test('the table guest sees the scoped video list before photo work finishes', async () => {
  const f = fixture();
  f.context.loadProfileMyDancrTv = () => assert.fail('no second video load');
  const opening = f.bridge.openInternalProfileMessage(f.event());
  const video = f.context.modalGallery.profileTvVideos[0];
  assert.equal(video.id, profile.videos[0].id);
  assert.equal(new URL(video.posterUrl).searchParams.get('token'), id(9));
  await opening;
});

test('videos without an approved poster retain playback without requesting a missing image', async () => {
  const f=fixture({staff:true}), event=f.event();
  event.data.profile={...profile,videos:profile.videos.map(video=>({...video,has_poster:false}))};
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.fetches.length,3);
  assert.equal(f.bridge.profile().internalVideos[0].posterUrl,'');
  assert.equal(await f.bridge.profile().internalVideos[0].loadVideoUrl(),'blob:protected-media');
});
test('closing the shared viewer returns control to the roster and clears private context', async () => {
  const f=fixture(); await f.bridge.openInternalProfileMessage(f.event()); f.bridge.closeInternalProfileFrame();
  assert.equal(f.bridge.profile(),null);
  assert.equal(f.messages.at(-1)[0].type,'mydancr:internal-profile-close');
});

test('signup and sign-in hand off to the parent without closing the embedded profile', async () => {
  for (const mode of ['signup', 'login']) {
    const f = fixture();
    await f.bridge.openInternalProfileMessage(f.event());
    const handlers = readFileSync(new URL('../src/live-shell/app/23-events.js', import.meta.url), 'utf8');
    const name = mode === 'signup' ? 'accountRequiredCreateLink' : 'accountRequiredSignInLink';
    const start = handlers.indexOf(`    ${name}?.addEventListener`);
    const handler = handlers.slice(start, handlers.indexOf('\n    });', start) + 7);
    let click;
    vm.runInNewContext(handler, {
      [name]: { addEventListener: (_name, fn) => { click = fn; } },
      startInternalProfileAuth: f.bridge.startInternalProfileAuth,
      closeProfileModal: () => assert.fail('The iframe must stay alive until its parent navigates'),
      closeAccountRequiredPrompt: () => assert.fail('Keep a usable prompt if storage is unavailable'),
    });
    click({ preventDefault() {} });
    assert.equal(f.messages.at(-1)[0].type, 'mydancr:internal-profile-auth');
    assert.equal(f.messages.at(-1)[0].mode, mode);
    assert.equal(f.messages.at(-1)[0].profileId, id(1));
    assert.equal(f.messages.at(-1)[1], 'https://example.invalid');
    assert.ok(f.bridge.profile());
  }
});

test('profile requests send one parent action, then share the confirmed status without resetting media', async () => {
  const f=fixture(); await f.bridge.openInternalProfileMessage(f.event());
  assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()), /Request at Table 1/);
  assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()), /aria-busy="false"><span class="internal-request-label">Request<\/span><span aria-hidden="true">›<\/span>/);
  f.bridge.sendInternalTableRequest(); f.bridge.sendInternalTableRequest();
  assert.equal(f.messages.filter(([message])=>message.type==='mydancr:internal-table-request').length,1);
  const updated=f.event(); updated.data.profile={...profile,requestsTonight:3,requestStatus:'pending',requestId:id(8)}; updated.data.request.confirmed=true;
  await f.bridge.openInternalProfileMessage(updated);
  assert.equal(f.opens.length,1,'Request status must not reset an open gallery');
  assert.equal(f.bridge.profile().requestsTonight,3);
  assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()), /disabled aria-busy="false"><span class="internal-request-sent-label">Request sent</);
  f.bridge.sendInternalTableRequest();
  assert.equal(f.messages.filter(([message])=>message.type==='mydancr:internal-table-request').length,1);
});

test('staff profiles show no guest table request action', async () => {
  const f=fixture({staff:true});await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),'');
  f.bridge.sendInternalTableRequest();
  assert.equal(f.messages.some(([message])=>message.type==='mydancr:internal-table-request'),false);
});

test('full-profile cancellation uses the exact request, blocks duplicates, and preserves the gallery', async()=>{
 const f=fixture(),event=f.event();event.data.profile={...profile,requestStatus:'acknowledged',requestId:id(8)};
 await f.bridge.openInternalProfileMessage(event);
 assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/aria-label="Cancel request at Table 1"/);
 assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/>Cancel</);
 assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/data-request-sent/);
 f.bridge.sendInternalTableRequest();f.bridge.sendInternalTableRequest();
 const cancel=f.messages.filter(([message])=>message.type==='mydancr:internal-table-cancel');
 assert.equal(cancel.length,1);assert.equal(cancel[0][0].profileId,profile.id);assert.equal(cancel[0][0].requestId,id(8));
 assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/disabled aria-busy="true">Cancelling…/);
 await f.bridge.openInternalProfileMessage(f.event());
 assert.equal(f.opens.length,1,'Cancelling must not reset the media viewer');
 assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/aria-label="Request at Table 1"/);
 assert.match(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/class="internal-request-label">Request<\/span><span/);
 assert.doesNotMatch(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),/data-request-sent/);
});

test('Internal shows only requests tonight and views while External keeps its metrics', () => {
  const script=readFileSync(new URL('../src/live-shell/app/12-sync-profile-photo-viewer-window.js',import.meta.url),'utf8');
  const renderer=script.slice(script.indexOf('    function profileActivityMetricsMarkup('),script.indexOf('    function dancerProfileDirectionsMarkup('));
  const context={followerNumber:()=>9,selectedCity:()=>'',tonightInterestCount:()=>999,profileViewsToday:()=>888};
  vm.runInNewContext(renderer+'\nthis.render=profileActivityMetricsMarkup;',context);
  const internal=context.render({internalRoster:true,requestsTonight:2}),external=context.render({});
  assert.match(internal,/internalRequestsTonight[^>]*>2</);assert.match(internal,/Requests tonight/);
  assert.doesNotMatch(internal,/Going|999|Followers|modalFollower/);
  assert.deepEqual([...internal.matchAll(/data-profile-metric="([^"]+)"/g)].map(match => match[1]), ['requests', 'views']);
  assert.match(internal,/modalProfileViews[^>]*>888</);assert.match(internal,/Views today/);
  assert.match(context.render({internalRoster:true,requestsTonight:2,metricsUnavailable:true}),/modalProfileViews[^>]*>—</);
  assert.match(external,/Going/);assert.match(external,/Views today/);assert.doesNotMatch(external,/Requests tonight/);
  assert.deepEqual([...external.matchAll(/data-profile-metric="([^"]+)"/g)].map(match => match[1]), ['followers', 'going', 'views']);
});
test('the same profile renderer omits Club Deals only for Internal context', () => {
  const script=readFileSync(new URL('../src/live-shell/app/12-sync-profile-photo-viewer-window.js',import.meta.url),'utf8');
  const renderer=script.slice(script.indexOf('    function profileModalGridMarkup('),script.indexOf('    function profileActionButtonMarkup('));
  const context={shiftStatus:()=>({}),selectedCity:()=>'',socialLinksMarkup:()=>'',dancerClubDealState:()=>({key:'available'}),
    profileDealTileMarkup:()=>'<div data-club-deal>Free Entry</div>',dancerProfileTonightTravelActionsMarkup:()=>'',isWorkingTonight:()=>true,
    liveProfileModalActionsMarkup:()=>'<button>Follow</button><button>Share</button>',escapeHtml:v=>v,shiftsMarkup:()=>'<p>Working Now</p>',
    liveProfileGoingActionsMarkup:()=>'<button>I’m Going</button>',internalProfileRequestActionsMarkup:()=>'<button>Request at Table 1</button>',internalProfileTableRequestMarkup:()=>'',internalProfileRosterStatusMarkup:()=>'',internalProfilePerformanceScoreMarkup:()=>'',profileLocationStatusTile:()=>''};
  vm.runInNewContext(renderer+'\nthis.render=profileModalGridMarkup;',context);
  const external=context.render({scheduled:true}),internal=context.render({scheduled:true,internalRoster:true});
  assert.match(external,/data-club-deal/); assert.doesNotMatch(internal,/data-club-deal|Free Entry|profile-tonight-deal/);
  for(const label of ['Follow','Share','Working Now']) assert.ok(external.includes(label)&&internal.includes(label));
  assert.match(internal,/Request at Table 1/);assert.doesNotMatch(internal,/I’m Going/);assert.match(external,/I’m Going/);
});


test('contribution score and period update in the staff profile without resetting media', async () => {
  const f = fixture({ staff: true });
  const scoreNode = { outerHTML: '' };
  f.context.document.querySelector = selector => selector === '.internal-profile-performance-score' ? scoreNode : null;
  const event = f.event();
  event.data.profile = { ...profile, performanceScore: { value: 87, period: '30d', early: false } };
  await f.bridge.openInternalProfileMessage(event);
  const reads = f.fetches.length;
  const gridSource = readFileSync('src/live-shell/app/12-sync-profile-photo-viewer-window.js', 'utf8');
  vm.runInNewContext(gridSource.match(/    function profileModalGridMarkup\([^]*?\n    \}/)[0], f.context);
  Object.assign(f.context, { shiftStatus: () => ({}), isWorkingTonight: () => true, shiftsMarkup: () => 'Working Now',
    profileLocationStatusTile: () => '', liveProfileModalActionsMarkup: () => '' });
  const initial = f.context.profileModalGridMarkup(f.bridge.profile());
  assert.match(initial, /Overall score<\/span><strong>87<span> \/100/);
  assert.match(initial, /<small>30 days<\/small>/);
  assert.ok(initial.indexOf('Overall score') < initial.indexOf('Working Now'));
  for (const [period, label] of [['tonight', 'Tonight'], ['7d', '7 days'], ['14d', '14 days'], ['30d', '30 days'], ['all', 'All time']]) {
    event.data.profile = { ...profile, performanceScore: { value: 0, period, early: true } };
    await f.bridge.openInternalProfileMessage(event);
    assert.match(scoreNode.outerHTML, /<strong>0<span> \/100/);
    assert.ok(scoreNode.outerHTML.includes(`${label} · Early data`));
    assert.equal(f.fetches.length, reads);
    assert.equal(f.opens.length, 1);
  }
  event.data.profile = { ...profile, performanceScore: { value: null, period: '30d', early: false } };
  await f.bridge.openInternalProfileMessage(event);
  assert.match(scoreNode.outerHTML, /<strong>—<\/strong>/);
  assert.match(scoreNode.outerHTML, /30 days · Not enough data/);
  for (const performanceScore of [undefined, { value: -1, period: '30d', early: false }, { value: 101, period: '30d', early: false },
    { value: '87', period: '30d', early: false }, { value: 87, period: '<script>', early: false }, { value: 87, period: '30d' }]) {
    event.data.profile = { ...profile, performanceScore };
    await f.bridge.openInternalProfileMessage(event);
    assert.equal(scoreNode.outerHTML, '', 'invalid or absent score context is cleared');
  }
  assert.equal(f.fetches.length, reads);
  assert.equal(f.opens.length, 1);
});

test('venue contribution scores never appear in guest or public profiles', async () => {
  const f = fixture();
  const event = f.event();
  const performanceScore = { value: 87, period: '30d', early: false };
  event.data.profile = { ...profile, performanceScore };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.bridge.profile().performanceScore, null);
  for (const view of [f.bridge.profile(), { performanceScore }, { internalRoster: true, internalGuestProfile: true, performanceScore }]) {
    assert.equal(f.context.internalProfilePerformanceScoreMarkup(view), '');
  }
});

test('staff table context matches the clicked request and updates without reloading media', async () => {
  const f = fixture({ staff: true });
  const contextNode = { outerHTML: '' };
  f.context.document.querySelector = selector => selector === '.internal-profile-table-context' ? contextNode : null;
  const event = f.event();
  event.data.profile = { ...profile, tableRequest: { id: 'request-one', tableLabel: 'Table <7>', state: 'pending' } };
  await f.bridge.openInternalProfileMessage(event);
  const reads = f.fetches.length;
  for (const [state, label] of [['pending', 'New request'], ['acknowledged', 'Seen by staff'], ['arrived', 'Arrived at table'], ['closed', 'Request closed']]) {
    event.data.profile = { ...profile, tableRequest: { id: 'request-one', tableLabel: 'Table <7>', state } };
    await f.bridge.openInternalProfileMessage(event);
    assert.ok(contextNode.outerHTML.includes(label));
    assert.match(contextNode.outerHTML, /Table &lt;7&gt;/);
    assert.equal(f.bridge.profile().scheduled, true, 'request status does not alter working status');
    assert.equal(f.fetches.length, reads, 'status-only updates do not reload private media');
    assert.equal(f.opens.length, 1, 'keep the open profile and media position');
  }
  event.data.profile = profile;
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(contextNode.outerHTML, '', 'the roster profile clears the previous request context');
  assert.equal(f.context.internalProfileTableRequestMarkup({ ...f.bridge.profile(), tableRequest: { state: 'unexpected', tableLabel: 'Table 1' } }), '');
});

test('staff table context is never shown in table guest or public profiles', async () => {
  const f = fixture();
  const event = f.event();
  event.data.profile = { ...profile, tableRequest: { id: 'request-one', tableLabel: 'Table 7', state: 'pending' } };
  await f.bridge.openInternalProfileMessage(event);
  assert.equal(f.bridge.profile().tableRequest, null);
  for (const view of [f.bridge.profile(), { tableRequest: event.data.profile.tableRequest }]) {
    assert.equal(f.context.internalProfileTableRequestMarkup(view), '');
  }
});

test('staff roster visibility matches the card and updates without reloading media', async () => {
  const f = fixture({ staff: true });
  const statusNode = { outerHTML: '' };
  f.context.document.querySelector = selector => selector === '.internal-profile-roster-status' ? statusNode : null;
  const event = f.event();
  event.data.profile = { ...profile, rosterStatus: 'Internal only' };
  await f.bridge.openInternalProfileMessage(event);
  const reads = f.fetches.length;
  for (const rosterStatus of ['Club roster only', 'Public MyDancr only', 'Both', 'Affiliated', 'Internal only', 'External only', 'Internal + External']) {
    event.data.profile = { ...profile, rosterStatus };
    await f.bridge.openInternalProfileMessage(event);
    assert.match(statusNode.outerHTML, /role="status"/);
    assert.ok(statusNode.outerHTML.includes(rosterStatus));
    assert.equal(f.bridge.profile().rosterStatus, rosterStatus);
    assert.equal(f.fetches.length, reads);
    assert.equal(f.opens.length, 1);
  }
  for (const rosterStatus of [null, undefined, '<script>unknown</script>']) {
    event.data.profile = { ...profile, rosterStatus };
    await f.bridge.openInternalProfileMessage(event);
    assert.equal(statusNode.outerHTML, '', 'unknown or absent status does not carry over from another card');
  }
  const guest = fixture();
  const guestEvent = guest.event();
  guestEvent.data.profile = { ...profile, rosterStatus: 'Internal only' };
  await guest.bridge.openInternalProfileMessage(guestEvent);
  assert.equal(guest.bridge.profile().rosterStatus, null);
  assert.equal(f.context.internalProfileRosterStatusMarkup({ rosterStatus: 'Internal only' }), '', 'public profiles omit staff roster details');
});

test('staff media recovers on an unchanged profile refresh after a temporary outage', async () => {
  const f = fixture({staff:true,mediaFailure:true});
  await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.bridge.profile().mainPhotoUrl,'');
  const failed = f.fetches.length;
  f.recover(); await f.bridge.openInternalProfileMessage(f.event());
  assert.ok(f.fetches.length > failed);
  assert.equal(f.bridge.profile().mainPhotoUrl,'blob:protected-media');
  const recovered = f.fetches.length;
  await f.bridge.openInternalProfileMessage(f.event());
  assert.equal(f.fetches.length,recovered,'A complete unchanged profile must preserve the viewer');
});


test('an internal-only VIP profile uses fresh authenticated club access and protected media, without table controls',async()=>{
 const f=fixture({generic:true,staff:true,publicPayload:{ok:true,profile}});
 const event=f.event({data:{type:'mydancr:public-profile-open',profileId:profile.id,slug:profile.slug,vipVenueId:id(20),vipRequest:{added:false,disabled:false,message:''}}});
 await f.bridge.openPublicProfileMessage(event);
 assert.equal(f.bridge.profile().vipProfile,true);assert.equal(f.bridge.profile().internalGuestProfile,true);
 assert.match(f.bridge.vipProfileRequestActionsMarkup(f.bridge.profile()),/Request/);
 assert.equal(f.bridge.internalProfileRequestActionsMarkup(f.bridge.profile()),'');
 const scoped=f.fetches.filter(item=>item.url.startsWith('/api/internal/'));
 assert.ok(scoped.length>=5);
 for(const item of scoped){assert.match(item.url,/vipVenueId=/);assert.match(item.options.headers.authorization,/Bearer/);assert.equal(item.options.cache,'no-store');}
 f.bridge.sendVipProfileRequest();assert.equal(f.messages.at(-1)[0].type,'mydancr:vip-profile-request');
 f.bridge.closeInternalProfileFrame();assert.equal(f.bridge.profile(),null);
});


test('public VIP profile authorization does not close the parent selection on open or queue updates',async()=>{
 const publicSource={id:profile.id,slug:profile.slug,stageName:profile.stage_name,verified:true,city:'Las Vegas'};
 const f=fixture({generic:true,staff:true});
 f.context.fetch=async(url,options)=>{f.fetches.push({url,options});return {ok:true,json:async()=>({ok:true,profile:url.startsWith('/api/internal/')?{...profile,is_public:true}:publicSource})};};
 const event=f.event({data:{type:'mydancr:public-profile-open',profileId:profile.id,slug:profile.slug,vipVenueId:id(20),vipRequest:{added:false,disabled:false,message:''}}});
 await f.bridge.openPublicProfileMessage(event);
 event.data.vipRequest.added=true;await f.bridge.openPublicProfileMessage(event);
 assert.equal(f.opens.length,1);assert.equal(f.bridge.profile().vipProfile,true);
 assert.equal(f.body.dataset.internalProfileBranded,undefined);
 assert.match(f.bridge.vipProfileRequestActionsMarkup(f.bridge.profile()),/>Requested<\/button>/);
 assert.ok(!f.messages.some(([message])=>message.type==='mydancr:internal-profile-close'));
});
