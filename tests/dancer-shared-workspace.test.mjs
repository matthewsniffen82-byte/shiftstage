import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { dashboardBadge } from '../app/components/dashboard-ui.ts';
import { mediaReview } from './helpers/media-review-label.mjs';
import * as mediaLimits from '../src/lib/dancr/media-limits.ts';
import * as clubMedia from '../src/lib/dancr/club-media-status.ts';
import { dancerAvatarPreview } from '../app/dashboard/dancer-avatar-preview.ts';
import { dancerMainPhotoSelection } from '../app/dashboard/dancer-main-photo-selection.ts';
import { mergeMediaLibraryItems } from '../app/dashboard/media-library-items.ts';
import { isMediaProcessing } from '../app/dashboard/media-preparation-progress.ts';
import { dancerMediaRequirementHint, dancerMissingMedia, dancerSubmissionMedia, dancerSubmissionVideoCount } from '../src/lib/dancr/dancer-submission-media.ts';

// Component event/effect tests; no browser, server, network, or production data.
function harness(file, props, { valid = true, save = async () => true, hash = '', mediaSubmitted = true } = {}) {
  const slots = [], listeners = new Map(), writes = [], location = { hash };
  let cursor = 0, dirty = true, effects = [], tree, saves = 0, lastSubmissionKey;
  const jsx = (type, props) => ({ type, props });
  const React = {
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      const slot = slots[index];
      slot.set ||= value => { const next = typeof value === 'function' ? value(slot.value) : value; if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; } };
      return [slot.value, slot.set];
    },
    useRef(initial) {
      const index = cursor++;
      return slots[index] ||= { current: initial === null ? { querySelector: selector => selector === '.dancer-profile-identity-form' ? { reportValidity: () => valid } : null } : initial };
    },
    useEffect(effect, deps) {
      const index = cursor++, previous = slots[index];
      if (!previous || deps.some((dep, i) => !Object.is(dep, previous.deps[i]))) effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() }; });
    },
    useCallback: fn => fn,
  };
  const modules = {
    "../components/dashboard-ui": { dashboardBadge, switchDashboardTab() {} },
    "../components/dashboard-help-scope": { useDashboardHelpArea() {}, DashboardHelpArea: 'HelpScope' },
    './dashboard-session': {setDancerMediaEditorVenue(){}},
    '@/src/lib/dancr/club-media-status': clubMedia,
    './dancer-avatar-preview': { dancerAvatarPreview },
    './dancer-main-photo-selection': { dancerMainPhotoSelection },
    './media-library-items': { mergeMediaLibraryItems },
    './media-preparation-progress': { isMediaProcessing },
    '@/src/lib/dancr/media-limits': mediaLimits,
    '@/src/lib/dancr/media-review-label': mediaReview,
    '@/src/lib/dancr/dancer-submission-media': { dancerMediaRequirementHint, dancerMissingMedia, dancerSubmissionVideoCount, dancerSubmissionMedia: (profile,ids) => dancerSubmissionMedia({ ...profile,
      dancer_photos: (profile.photos || []).map(photo => ({ ...photo, review_status: photo.status, is_primary: photo.isPrimary })),
      pending_photo_reviews: (profile.photos || []).filter(photo => photo.status === 'pending').map(photo => ({ ...photo, upload_context: photo.isPrimary ? 'profile_main' : 'profile_gallery' })),
    },ids) },
    react: { ...React, isValidElement: node => Boolean(node && typeof node === 'object' && node.props), cloneElement: (node, props) => ({ ...node, props: { ...node.props, ...props } }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    './DashboardShared': { AvatarUploadBusyContext: { Provider: 'AvatarProvider' }, persistedDancerStageName: p => p?.stageName || '', saveDancerProfileEditor: async () => { saves++; return save(); } },
    './DancerPhotoPanel': { rejectedPhotoItemsFromProfile: () => [], dancerPhotoItemsFromProfile: p => p?.photos || [], relabelPhotoItems: p => p },
    './useDancerProfileVideos': { useDancerProfileVideos: () => ({ uploadedVideos: [{id:"required-video",status:"approved"}], setUploadedVideos() {}, isMediaLoading: false, mediaError: '' }) },
    './DancerDashboardIdentity': { DancerDashboardIcon: 'Icon', DancerDashboardAvatar: 'DashboardAvatar' },
    './DancerProfileUploadContext': { DancerProfileUploadContext: { Provider: 'UploadProvider' },DancerMediaPreviewContext: { Provider: 'PreviewProvider' } },
    './DancerUploadFeedback': { DancerCanLeaveUploadContext: { Provider: 'UploadSafetyProvider' }, DancerPendingUploadsContext: { Provider: 'PendingUploadsProvider' }, DancerMediaSubmissionReceipt: 'SubmissionReceipt' },
    '@/app/dancers/[slug]/DancerPhotoCarousel': { DancerPhotoCarousel: 'Carousel' },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, {
    exports, require: name => modules[name] || { __esModule: true, default: name },
    window: { location, history: { replaceState: (_, __, value) => { writes.push(value); location.hash = value; } }, requestAnimationFrame: fn => { fn(); return 1; }, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) },
    URLSearchParams, document: { getElementById: () => null }, HTMLDetailsElement: class {},
  });
  function render() {
    for (let count = 0; dirty && count < 30; count++) {
      dirty = false; cursor = 0; effects = [];
      tree = exports.default(props); effects.forEach(effect => effect());
      const batch = nodes().find(node => node.type === './DancerMediaEditor')?.props.footer;
      if (batch?.props.onSubmissionStatusChange && lastSubmissionKey !== batch.props.refreshKey) {
        lastSubmissionKey = batch.props.refreshKey;
        batch.props.onSubmissionStatusChange({ ready: true, submitted: mediaSubmitted }, '');
      }
    }
    assert.equal(dirty, false, 'effects should settle');
    return tree;
  }
  const nodes = (node = tree) => !node || typeof node !== 'object' ? [] : [node, ...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(child => nodes(child))];
  const button = label => nodes().find(node => node.type === 'button' && node.props.children === label);
  render();
  return { exports, nodes, button, listeners, writes,
    library: kind => nodes().find(node => node.type === 'UploadProvider').props.value.renderLibrary(kind, []),
    get saves() { return saves; },
    render: () => { dirty = true; return render(); },
    update(next) { props = { ...props, ...next }; dirty = true; render(); },
    navigate(hash) { location.hash = hash; listeners.get('hashchange')?.(); dirty = true; render(); },
    async click(label) { const element = button(label); assert.ok(element, label); element.props.onClick(); dirty = true; render(); await new Promise(resolve => setImmediate(resolve)); dirty = true; render(); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}
const editorFile = 'app/dashboard/DancerProfileWorkspace.tsx';
const profile = { id: 'fixture', stageName: 'Star', city: 'Las Vegas', avatarPhotoUrl: 'face.jpg', photos: [{ id: 'approved', status: 'approved', isPrimary: true, imageUrl: 'approved.jpg' }, { id: 'pending', status: 'pending', imageUrl: 'pending.jpg' }] };
const props = { profile, draftIdentity: { stageName: 'Star', city: 'Las Vegas' }, identityContent: { type: 'IdentityForm' } };
const editingProps = { ...props, draftIdentity: { stageName: 'Draft', city: 'Las Vegas' } };
const readyProfile = { ...profile, photos: [...profile.photos, { id: 'extra-one', status: 'approved' }, { id: 'extra-two', status: 'approved' }] };

test('onboarding reports readiness to the single profile form while returning editors save directly', async () => {
  const receipts = [];
  const setup = harness(editorFile, { ...editingProps, profile: readyProfile, onboarding: true,
    onMediaSubmissionChange: (submitted, ready) => receipts.push({ submitted, ready }) });
  assert.equal(setup.button('Continue to agreement'), undefined);
  assert.equal(setup.button('Save changes'), undefined);
  assert.equal(receipts.at(-1).ready, true);
  assert.equal(setup.saves, 0);
  setup.update({ draftIdentity: { stageName: '', city: '' } });
  assert.equal(receipts.at(-1).ready, false);
  const returning = harness(editorFile, { ...editingProps, profile: readyProfile, onboarding: false });
  await returning.click('Save changes');
  assert.equal(returning.saves, 1);
});

test('duplicate save events are ignored until the first save settles', async () => {
  let resolve;
  const ui = harness(editorFile, editingProps, { save: () => new Promise(done => { resolve = done; }) });
  const save = ui.button('Save changes');
  save.props.onClick(); save.props.onClick(); ui.render();
  assert.equal(ui.saves, 1);
  assert.equal(ui.button('Saving…').props.disabled, true);
  resolve(true); await new Promise(done => setImmediate(done)); ui.render();
  assert.equal(ui.button('Save changes').props.disabled, false);
});

test('uploads lock save and media controls and retain a navigation warning', () => {
  const ui = harness(editorFile, { ...editingProps, uploadBusy: true });
  assert.equal(ui.button('Save changes').props.disabled, true);
  assert.equal(ui.nodes().find(node => node.type === 'summary' && node.props['aria-disabled']).props['aria-disabled'], true);
  assert.ok(ui.listeners.has('beforeunload'));
  assert.equal(ui.nodes().find(node => node.type === 'fieldset').props.disabled, false, 'upload cancellation and crop choices remain operable');
  ui.button('Save changes').props.onClick(); assert.equal(ui.saves, 0);
  ui.update({ uploadBusy: false, draftIdentity: props.draftIdentity }); assert.equal(ui.listeners.has('beforeunload'), false);
});

test('profile details stay visible with no preview toggle', () => {
  const ui = harness(editorFile, { ...props, draftIdentity: { stageName: 'New name', city: 'Las Vegas' } });
  const formArea = ui.nodes().find(node => node.type === 'fieldset');
  assert.ok(!formArea.props.hidden);
  assert.ok(ui.nodes().some(node => node.type === 'IdentityForm'));
  assert.equal(ui.button('Preview'), undefined);
  assert.equal(ui.saves, 0);
});

test('legacy deep links select their destination and profile contents remain mounted after leaving', () => {
  const ui = harness('app/dashboard/DancerDashboardWorkspace.tsx', { overview: 'Overview content', profile: 'Profile editor', results: 'Results content', account: 'Account content' }, { hash: '#dancer-profile-media' });
  assert.equal(ui.nodes().find(n => n.props?.id === 'dancer-destination-profile').props.hidden, false);
  const results = ui.nodes().find(n => n.type === 'button' && n.props['aria-controls'] === 'dancer-destination-results');
  results.props.onClick(); ui.render();
  const profilePanel = ui.nodes().find(n => n.props?.id === 'dancer-destination-profile');
  assert.equal(profilePanel.props.hidden, true); assert.equal(profilePanel.props.children.props.children, 'Profile editor');
  ui.update({ busy: true }); assert.ok(ui.nodes().filter(n => n.type === 'button').every(n => n.props.disabled));
  assert.equal(ui.nodes().find(n => n.props?.id === 'dancer-navigation-busy').props.role, 'status');
  assert.match(ui.nodes().find(n => n.props?.id === 'dancer-navigation-busy').props.children, /before switching dashboard sections/i);
  for (const [hash, destination] of [['#dancer-schedule','overview'],['#dancer-performance','results'],['#dancer-support','account'],['#dancer-visibility','profile'],['#dancer-videos-title','profile'],['#dancer-main-photo','profile'],['#dancer-face-photo','profile']]) assert.equal(ui.exports.dancerDashboardDestination(hash), destination);
});

test('media links reveal the profile and pass its visibility to the retained editor on every visit', () => {
  for (const hash of ['#dancer-main-photo', '#dancer-face-photo', '#dancer-profile-media-library', '#dancer-profile-video-library']) {
    const ui = harness('app/dashboard/DancerDashboardWorkspace.tsx', {
      overview: 'Overview content', profile: active => ({ type: 'ProfileEditor', props: { active } }),
    });
    const panel = () => ui.nodes().find(n => n.props?.id === 'dancer-destination-profile');
    const editor = () => panel().props.children.props.children;
    ui.navigate(hash);
    assert.equal(panel().props.hidden, false, hash);
    assert.equal(editor().type, 'ProfileEditor');
    assert.equal(editor().props.active, true);
    ui.navigate('#dancer-overview');
    assert.equal(panel().props.hidden, true);
    assert.equal(editor().type, 'ProfileEditor', 'uploads stay mounted when leaving Profile');
    assert.equal(editor().props.active, false, 'a hidden profile cannot retain an open modal');
    ui.navigate(hash);
    assert.equal(panel().props.hidden, false);
    assert.equal(editor().props.active, true);
    ui.update({ busy: true });
    ui.navigate('#dancer-account');
    assert.equal(editor().props.active, true, 'busy upload navigation remains blocked');
    ui.unmount();
  }
});

test('dancer tab badges separate the number from the background and keep the full accessible count', () => {
  const ui = harness('app/dashboard/DancerDashboardWorkspace.tsx', { unreadCount: 1 });
  const badges = () => ui.nodes().filter(node => node.props?.className === 'dashboard-nav-count');
  assert.equal(badges().length, 1);
  assert.equal(badges()[0].props.children.type, 'span');
  assert.equal(badges()[0].props.children.props.children, '1');
  assert.equal(badges()[0].props['data-wide'], undefined);
  const account = () => ui.nodes().find(node => node.props?.['aria-controls'] === 'dancer-destination-account');
  assert.equal(account().props['aria-current'], undefined);
  ui.navigate('#dancer-notifications');
  assert.equal(account().props['aria-current'], 'page');
  assert.equal(badges()[0].props.children.props.children, '1');
  ui.update({ unreadCount: 105, requestCount: 2, profileCount: 12 });
  assert.deepEqual(badges().map(node => [node.props['aria-label'], node.props.children.props.children]), [
    ['2 pending requests', '2'], ['12 profile tasks', '12'], ['105 unread notifications', '99+'],
  ]);
  assert.equal(badges()[2].props['data-wide'], true);
  ui.update({ unreadCount: 0, requestCount: 0, profileCount: 0 });
  assert.equal(badges().length, 0);
});

test('profile shortcuts open the Profile tab and notification links open Account', () => {
  const ui = harness('app/dashboard/DancerDashboardWorkspace.tsx', { overview: 'Overview content', profile: 'Profile editor' });
  assert.equal(ui.exports.dancerDashboardDestination('#dancer-notifications'), 'account');
  assert.equal(ui.nodes().find(n => n.props?.id === 'dancer-destination-profile').props.hidden, true);
  for (const hash of ['#dancer-details-section', '#dancer-visibility', '#dancer-share', '#dancer-view-profile']) {
    ui.navigate(hash);
    const panel = ui.nodes().find(n => n.props?.id === 'dancer-destination-profile');
    assert.equal(panel.props.hidden, false);
    assert.equal(panel.props.children.props.children, 'Profile editor');
    ui.navigate('#dancer-overview');
  }
});


test('editing details clears a previous saved confirmation', async () => {
  const ui = harness(editorFile, editingProps);
  await ui.click('Save changes');
  assert.ok(ui.nodes().some(n => n.props?.role === 'status' && n.props.children === 'Changes saved.'));
  ui.update({ draftIdentity: { stageName: 'A new name', city: 'Las Vegas' } });
  assert.ok(!ui.nodes().some(n => n.props?.role === 'status' && n.props.children === 'Changes saved.'));
  assert.ok(ui.listeners.has('beforeunload'));
});

test('the library combines approved and pending photos, with main photos first', () => {
  const ui = harness(editorFile, { ...props, profile: { ...profile, photos: [...profile.photos, { id: 'pending-main', isPrimary: true, status: 'pending' }, { id: 'extra', status: 'approved' }] } });
  const library = ui.library('photos');
  assert.deepEqual(Array.from(library.props.photos, photo => photo.id), ['approved', 'pending-main', 'pending', 'extra']);
  const emptyMain = harness(editorFile, { ...props, profile: { ...profile, photos: [{ id: 'gallery', status: 'approved' }] } });
  assert.equal(emptyMain.library('photos').props.photos.length, 1);
});

test('incomplete media blocks the single setup action until enough photos are saved', () => {
  for (const photos of [profile.photos, [{ id: 'main-review', isPrimary: true, status: 'pending', moderationStatus: 'pending_review' }]]) {
    let ready;
    const ui = harness(editorFile, { ...props, onboarding: true, profile: { ...profile, photos, avatarPhotoUrl: '', pending_avatar_review: { status: 'pending_review' } },
      onMediaSubmissionChange: (_, value) => { ready = value; } });
    assert.equal(ready, false);
    assert.match(ui.nodes().find(node => node.type === './DancerMediaEditor').props.footer.props.submissionHint, /Add .* more photos?/);
    ui.update({ profile: readyProfile });
    assert.equal(ready, true);
    assert.equal(ui.saves, 0);
  }
});
