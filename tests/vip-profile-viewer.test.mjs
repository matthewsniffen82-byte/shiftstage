import assert from 'node:assert/strict';
import test from 'node:test';
import feedback from '../public/profile-action-feedback.js';
import { dashboardHarness, guest, venues, state } from './helpers/vip-dashboard-fixture.mjs';
import { plannerHarness } from './helpers/vip-planner-fixture.mjs';
import { vipProfileSlug } from '../src/lib/dancr/vip-dashboard.ts';
import { VIP_DRAFT_PREFIX } from '../src/lib/dancr/vip-draft-storage.ts';

const dancers = [
  { id: '00000000-0000-4000-8000-000000000001', stage_name: 'Aria', profileHref: '/dancers/aria', canRequest: true, working_now: true, following: true, previewPhotoIds: ['one', 'two'], profileSummary: { photoCount: 2, videoCount: 1, followerCount: 7, profileViewsToday: 18 } },
  { id: '00000000-0000-4000-8000-000000000002', stage_name: 'Nova', profileHref: '/dancers/nova', canRequest: true, working_now: true },
];
const harness = () => dashboardHarness({ hash: '#vip-plan', initialVenueId: venues[0].id,
  request: async url => state(new URL(url, 'https://example.test').searchParams.get('venueId') || venues[0].id, { dancers }) });
const click = (overrides = {}) => ({ button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...overrides });

test('normal VIP clicks open the shared viewer; modified clicks retain the homepage URL', () => {
  const opened = [];
  const ui = plannerHarness({ dancers, onOpenProfile: dancer => { opened.push(dancer.id); return true; } });
  const link = ui.nodes().find(node => node.type === 'a');
  assert.equal(link.props.href, '/?profile=aria');
  assert.equal(link.props.target, undefined);
  for (const override of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    link.props.onClick(click(override));
  }
  assert.deepEqual(opened, []);
  const event = click(); link.props.onClick(event);
  assert.equal(event.defaultPrevented, true); assert.deepEqual(opened, [dancers[0].id]);
  assert.equal(ui.props.draft.selected.length, 0, 'opening a profile does not select it');
  for (const profileHref of ['https://foreign.test/dancers/aria', '//foreign.test/dancers/aria', '/dancers/%zz', '/dancers/', '/vip']) {
    assert.equal(vipProfileSlug({ profileHref }), '');
  }
});

test('VIP card intent prepares the profile and opening hands off the already displayed image', async () => {
  const ui = harness(); await ui.settle();
  const planner = plannerHarness({ dancers, onPrepareProfile: ui.planner().props.onPrepareProfile, onOpenProfile: ui.planner().props.onOpenProfile });
  const link = planner.nodes().find(node => node.type === 'a');
  for (const event of ['onPointerEnter', 'onPointerDown', 'onFocus']) link.props[event]();
  ui.render();
  assert.deepEqual({ ...ui.profileViewer().props.prefetchProfile }, { id: dancers[0].id, venueId: venues[0].id, previewPhotoIds: dancers[0].previewPhotoIds });
  assert.equal(ui.profileViewer().props.profileId, '', 'intent must not open the dialog');
  const photo = 'blob:https://example.test/already-loaded-roster-photo';
  const sourceCard = { querySelector: () => ({ currentSrc: photo }) };
  link.props.onClick(click({ currentTarget: sourceCard }));
  ui.render();
  assert.equal(ui.profileViewer().props.loadingIdentity.photoUrl, photo);
  assert.equal(ui.profileViewer().props.loadingIdentity.sourceCard, sourceCard);
  assert.equal(ui.profileViewer().props.loadingIdentity.venueName, venues[0].name);
  assert.equal(ui.profileViewer().props.loadingIdentity.workingNow, true);
  assert.deepEqual(ui.profileViewer().props.loadingIdentity.vipSummary, dancers[0].profileSummary);
  ui.profileViewer().props.onClose(); ui.render();
  assert.equal(ui.planner().props.draft.selected.length, 0);
  ui.unmount();
});

test('VIP grid and Overview expand from the tapped portrait even if the row moves before the viewer opens', async () => {
  const ui = harness(); await ui.settle();
  const dialog = {
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: false }) } },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 }),
    animate: (frames, options) => ({ frames, options }),
  };
  for (const view of ['plan', 'overview']) {
    if (view === 'overview') { ui.navigate(view); await ui.settle(); }
    const link = view === 'plan' ? ui.planner() : ui.workingFollowing();
    const portrait = view === 'plan'
      ? { left: 245, top: 630, right: 353, bottom: 822, width: 108, height: 192 }
      : { left: 18, top: 300, right: 66, bottom: 360, width: 48, height: 60 };
    let position = portrait;
    const row = {
      isConnected: true,
      querySelector: () => ({ getBoundingClientRect: () => position }),
      getBoundingClientRect: () => assert.fail('use the portrait, not the entire row'),
    };
    assert.equal(link.props.onOpenProfile(dancers[0], '/aria.jpg', row), true);
    position = { ...portrait, top: -300, bottom: -100 };
    ui.render();
    const { sourceRect, sourceCard } = ui.profileViewer().props.loadingIdentity;
    assert.equal(sourceRect, portrait);
    assert.equal(sourceCard, undefined, 'a later layout read must not override the tap');
    const animation = feedback.profileTransition(dialog, sourceRect);
    assert.equal(animation.options.duration, 240);
    assert.equal(animation.frames[0].translate, view === 'plan' ? '104px 326px' : '-153px -70px');
    assert.equal(animation.frames[1].scale, '1');
    ui.profileViewer().props.onClose(); ui.render();
  }
  ui.unmount();
});

test('pending request cards open from the displayed portrait and stay open through a requests refresh', async () => {
  const member = { id: dancers[0].id, stageName: 'Aria' };
  const pending = { id: 'visit', venue_id: venues[0].id, dancers: [member], status: 'pending' };
  const ui = dashboardHarness({ hash: '#vip-requests', initialVenueId: venues[0].id,
    request: async () => state(venues[0].id, { dancers: [], requests: [pending] }) });
  await ui.settle();
  const open = ui.requests().props.onOpenDancer;
  ui.requests().props.onPrepareDancer(pending, dancers[1].id); ui.render();
  assert.equal(ui.profileViewer().props.prefetchProfile, undefined);
  ui.requests().props.onPrepareDancer(pending, member.id); ui.render();
  assert.deepEqual({ ...ui.profileViewer().props.prefetchProfile }, { id: member.id, venueId: venues[0].id });
  assert.equal(ui.profileViewer().props.profileId, '');
  open(pending, { id: dancers[1].id, stageName: 'Other' }); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  const bounds = { left: 20, top: 440, right: 119, bottom: 616, width: 99, height: 176 };
  open(pending, member, '/aria.jpg', { getBoundingClientRect: () => bounds }); ui.render();
  const viewer = ui.profileViewer().props;
  assert.equal(viewer.profileId, member.id);
  assert.equal(viewer.vipVenueId, pending.venue_id);
  assert.equal(viewer.loadingIdentity.photoUrl, '', 'a request avatar cannot stand in for the portrait');
  assert.equal(viewer.loadingIdentity.sourceRect, bounds);
  assert.equal(viewer.publicSlug, undefined);
  assert.equal(viewer.vipRequest, undefined);
  ui.event('focus'); await ui.settle();
  assert.equal(ui.profileViewer().props.profileId, member.id);
  assert.equal(ui.profileViewer().props.loadingIdentity.sourceRect, bounds);
  ui.profileViewer().props.onClose(); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  ui.unmount();
});

test('confirmed visits open only their current club profiles and close a profile when access ends', async () => {
  const member = { id: dancers[0].id, stageName: 'Aria', photoUrl: '/main.jpg',
    preview: { city: 'Las Vegas', profileImages: { portraitUrl: '/main.jpg' }, previewPhotoIds: ['photo'] } };
  let visit = { id: 'confirmed', venue_id: venues[0].id, status: 'confirmed', dancers: [member] };
  const ui = dashboardHarness({ hash: '#vip-requests', initialVenueId: venues[0].id,
    request: async () => state(venues[0].id, { dancers: [], requests: [visit] }) });
  await ui.settle();
  const open = ui.requests().props.onOpenDancer;
  open({ ...visit, venue_id: venues[1].id }, member); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  open(visit, member); ui.render();
  const viewer = ui.profileViewer().props;
  assert.equal(viewer.profileId, member.id);
  assert.equal(viewer.loadingIdentity.photoUrl, member.photoUrl);
  assert.deepEqual(viewer.prefetchProfile.previewPhotoIds, ['photo']);
  assert.equal(viewer.vipRequest, undefined);
  visit = { ...visit, dancers: [{ id: member.id, stageName: member.stageName, photoUrl: null }] };
  ui.event('focus'); await ui.settle();
  assert.equal(ui.profileViewer().props.profileId, '');
  ui.requests().props.onOpenDancer(visit, member); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  ui.unmount();
});

test('Overview opens the confirmed visit’s dancers even when the requests list and followed roster are empty', async () => {
  const profileImages = { portraitUrl: '/main.jpg', avatar: { url: '/aria.jpg', focalX: 0, focalY: 12, revision: 'current' } };
  const member = { id: dancers[0].id, stageName: 'Aria', preview: { city: 'Miami', working_now: false, profileImages,
    profileSummary: dancers[0].profileSummary, previewPhotoIds: dancers[0].previewPhotoIds } };
  let nextVisit = { id: 'confirmed-visit', venue_id: venues[0].id, status: 'confirmed', dancers: [member] };
  const ui = dashboardHarness({ hash: '#vip-overview', initialVenueId: venues[0].id,
    request: async () => state(venues[0].id, { dancers: [], requests: [], summary: { upcoming: 1, nextVisit } }) });
  await ui.settle();
  const card = ui.requests().props;
  assert.equal(card.featured, true);
  const visit = card.requests[0];
  card.onOpenDancer(visit, { id: dancers[1].id, stageName: 'Other' }); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  const bounds = { left: 145, top: 260, right: 244, bottom: 436, width: 99, height: 176 };
  card.onOpenDancer(visit, member, '/aria.jpg', { querySelector: () => ({ getBoundingClientRect: () => bounds }) }); ui.render();
  assert.equal(ui.profileViewer().props.profileId, member.id);
  assert.equal(ui.profileViewer().props.loadingIdentity.city, 'Miami');
  assert.equal(ui.profileViewer().props.loadingIdentity.workingNow, false);
  assert.deepEqual(ui.profileViewer().props.loadingIdentity.vipSummary, member.preview.profileSummary);
  assert.deepEqual(ui.profileViewer().props.prefetchProfile.previewPhotoIds, member.preview.previewPhotoIds);
  assert.equal(ui.profileViewer().props.loadingIdentity.photoUrl, profileImages.portraitUrl);
  assert.deepEqual(ui.profileViewer().props.loadingIdentity.vipAvatar, profileImages.avatar);
  assert.equal(ui.profileViewer().props.loadingIdentity.sourceRect, bounds);
  assert.equal(ui.profileViewer().props.vipRequest, undefined);
  ui.event('focus'); await ui.settle();
  assert.equal(ui.profileViewer().props.profileId, member.id);
  nextVisit = { ...nextVisit, id: 'another-visit' };
  ui.event('focus'); await ui.settle();
  assert.equal(ui.profileViewer().props.profileId, '');
  ui.unmount();
});

test('VIP grid selections announce adding and removing without submitting a request', async () => {
  const ui = harness(); await ui.settle();
  const planner = plannerHarness({ dancers, onFeedback: ui.planner().props.onFeedback });
  const toast = () => ui.nodes().find(node => node.props?.className === 'vip-action-toast');
  planner.select(dancers[0].id); ui.render();
  assert.equal(toast().props.children, 'Aria added to your visit');
  assert.equal(toast().props.role, 'status');
  planner.select(dancers[0].id, false); ui.render();
  assert.equal(toast().props.children, 'Aria removed from your visit');
  ui.advance(3500);
  assert.equal(toast().props.children, '');
  assert.equal(ui.calls.some(call => call.options.method === 'POST'), false);
  ui.unmount();
});

test('Request merges with Quick Add and stays open; Back returns to the mounted planner and queue', async () => {
  const ui = harness(); await ui.settle();
  assert.equal(ui.profileViewer().props.prewarm, true);
  const draft = { selected: [dancers[1].id], date: '2026-12-05', time: '21:30' };
  ui.planner().props.onChange(draft); ui.render();
  const planner = ui.planner();
  assert.equal(planner.props.onOpenProfile(dancers[0]), true); ui.render();
  assert.equal(ui.profileViewer().props.profile, null);
  assert.equal(ui.profileViewer().props.publicSlug, 'aria');
  assert.equal(ui.profileViewer().props.vipVenueId, venues[0].id);
  assert.equal(ui.profileViewer().props.publicActions.following, true);
  const writes = ui.writes.length;
  ui.profileViewer().props.onVipRequest(); ui.render();
  assert.equal(ui.profileViewer().props.profileId, dancers[0].id);
  assert.equal(ui.profileViewer().props.vipRequest.added, true);
  assert.equal(ui.planner().type, planner.type); assert.equal(ui.planner().key, planner.key);
  assert.equal(ui.writes.length, writes, 'adding must not navigate');
  assert.deepEqual([...ui.planner().props.draft.selected], [dancers[1].id, dancers[0].id]);
  assert.equal(ui.planner().props.draft.time, draft.time);
  assert.equal(ui.calls.some(call => call.options.method), false, 'no separate API request is submitted');
  ui.profileViewer().props.onVipRequest(); ui.render();
  assert.equal(ui.profileViewer().props.profileId, dancers[0].id);
  assert.equal(ui.profileViewer().props.vipRequest.added, false);
  assert.deepEqual([...ui.planner().props.draft.selected], [dancers[1].id]);
  assert.deepEqual(JSON.parse(ui.storage.get(VIP_DRAFT_PREFIX + guest.id)).drafts[venues[0].id], draft);
  assert.equal(ui.calls.some(call => call.options.method), false, 'removing a selection never cancels a submitted visit');
  ui.profileViewer().props.onVipRequest(); ui.render();
  const stored = JSON.parse(ui.storage.get(VIP_DRAFT_PREFIX + guest.id));
  assert.deepEqual(stored.drafts[venues[0].id].selected, [dancers[1].id, dancers[0].id]);
  ui.profileViewer().props.onClose(); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  await ui.settle();
  assert.deepEqual([...ui.planner().props.draft.selected], [dancers[1].id, dancers[0].id]);
  assert.equal(ui.planner().key, planner.key);
  ui.planner().props.onOpenProfile(dancers[0]); ui.render();
  assert.equal(ui.profileViewer().props.vipRequest.added, true, 'reopening already queued profiles shows Requested');
  assert.equal(ui.profileViewer().props.vipRequest.disabled, false);
  ui.unmount();
});

test('a full queue leaves the profile open with an error; session and venue changes cannot add to it', async () => {
  const ui = harness(); await ui.settle();
  ui.planner().props.onChange({ selected: Array.from({ length: 10 }, (_, i) => `existing-${i}`), date: '', time: '' }); ui.render();
  ui.planner().props.onOpenProfile(dancers[0]); ui.render();
  ui.profileViewer().props.onVipRequest(); ui.render();
  assert.match(ui.profileViewer().props.vipRequest.message, /10 dancers/);
  assert.equal(ui.profileViewer().props.vipRequest.added, false);
  assert.equal(ui.profileViewer().props.profileId, dancers[0].id);
  ui.planner().props.onChange({ selected: [], date: '', time: '' }); ui.render();
  ui.session({ id: 'someone-else', role: 'customer' });
  ui.profileViewer().props.onVipRequest(); ui.render();
  assert.equal(ui.planner().props.draft.selected.length, 0);
  ui.session(guest);
  ui.nodes().find(node => node.type === 'select').props.onChange({ target: { value: venues[1].id } }); await ui.settle();
  assert.equal(ui.profileViewer().props.profileId, '');
  ui.profileViewer().props.onVipRequest(); ui.render();
  assert.equal(ui.planner().props.draft.selected.length, 0);
  ui.unmount();
});

test('profile load failure leaves the dashboard usable with its queue intact', async () => {
  const ui = harness(); await ui.settle();
  ui.planner().props.onChange({ selected: [dancers[1].id], date: '', time: '' }); ui.render();
  ui.planner().props.onOpenProfile(dancers[0]); ui.render();
  ui.profileViewer().props.onError(); ui.render();
  assert.equal(ui.profileViewer().props.profileId, '');
  assert.deepEqual([...ui.planner().props.draft.selected], [dancers[1].id]);
  assert.ok(ui.nodes().some(node => typeof node.props?.children === 'string' && /profile is unavailable/.test(node.props.children)));
  ui.unmount();
});

test('a background roster refresh keeps the open VIP request active and accepts a local selection', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  let refreshing = false;
  const roster = state(venues[0].id, { dancers });
  const ui = dashboardHarness({ hash: '#vip-plan', request: async () => refreshing ? pending : roster });
  await ui.settle();
  ui.planner().props.onOpenProfile(dancers[0]); ui.render();
  const current = () => ui.profileViewer().props;
  const selection = current().loadingIdentity;
  const reads = ui.calls.length;
  refreshing = true;
  ui.event('focus');
  assert.equal(ui.calls.length, reads + 1, 'availability still refreshes');
  assert.equal(current().vipRequest.disabled, false, 'a pending read cannot dim Request');
  current().onVipRequest(); ui.render();
  assert.equal(current().vipRequest.added, true);
  finish(roster); await ui.settle();
  assert.equal(current().profileId, selection.id);
  assert.equal(current().vipRequest.disabled, false);
  assert.equal(current().vipRequest.added, true);
  assert.deepEqual([...ui.planner().props.draft.selected], [selection.id]);
  assert.equal(ui.calls.some(call => call.options.method === 'POST'), false);
  ui.unmount();
});

test('profile requests disable after a dancer checks out during a dashboard refresh', async () => {
  let working = true;
  const ui = dashboardHarness({ hash: '#vip-plan', request: async () => state(venues[0].id, {
    dancers: dancers.map(dancer => ({ ...dancer, working_now: working })),
  }) });
  await ui.settle(); ui.planner().props.onOpenProfile(dancers[0]); ui.render();
  assert.equal(ui.profileViewer().props.vipRequest.disabled, false);
  working = false; ui.event('focus'); await ui.settle();
  assert.equal(ui.profileViewer().props.vipRequest.disabled, true);
  ui.profileViewer().props.onVipRequest(); ui.render();
  assert.deepEqual([...ui.planner().props.draft.selected], []);
  assert.match(ui.profileViewer().props.vipRequest.message, /Only dancers working now/);
  ui.unmount();
});


test('a live VIP refresh removes an Incognito dancer from an open profile and the draft', async () => {
 let visible = true;
 const ui = dashboardHarness({ hash:'#vip-plan', request:async()=>state(venues[0].id,{dancers:visible?dancers:[]}) });
 await ui.settle(); ui.planner().props.onOpenProfile(dancers[0]); ui.render();
 ui.profileViewer().props.onVipRequest(); ui.render();
 visible=false;ui.event('focus');await ui.settle();
 assert.equal(ui.profileViewer().props.profileId,'');
 assert.deepEqual([...ui.planner().props.draft.selected],[]);ui.unmount();
});
