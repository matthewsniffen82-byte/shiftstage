import * as clubMedia from '../src/lib/dancr/club-media-status.ts';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { mediaReview } from './helpers/media-review-label.mjs';
import * as preparationProgress from '../app/dashboard/media-preparation-progress.ts';
import { mediaUploadError } from '../app/dashboard/media-upload-feedback.ts';
import { dancerMainPhotoSelection } from '../app/dashboard/dancer-main-photo-selection.ts';

const compile = path => ts.transpileModule(readFileSync(path, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mapping = {};
runInNewContext(compile("app/dashboard/DancerPhotoPanel.tsx"), { exports: mapping, require: name => name === '@/src/lib/dancr/media-review-label' ? mediaReview : {} });
const code = compile("app/dashboard/DancerMainPhotoPanel.tsx");
const main = { id: "main", imageUrl: "/main.jpg", is_primary: true, review_status: "approved" };
const pending = { id: "review", previewUrl: "/private-review.jpg", is_primary: true, status: "pending_review" };

function fixture(profile = {}, result, { confirm = true, removeFails = false, clubStatuses = [], selectedClubMedia, onboarding = false, inline = false } = {}) {
  const slots = [], exports = {}, uploads = [], deletes = [];
  let cursor = 0, tree;
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useRef(initial) { return slots[cursor++] ||= { current: initial }; },
    useEffect() {},
  };
  runInNewContext(code, {
    exports, AbortController, Error, crypto: globalThis.crypto, window: {},
    require(name) {
      if (name === "../components/dashboard-dialog") return { confirmDashboardAction: async () => confirm };
      if (name === "react") return hooks;
      if (name === "@/src/lib/dancr/club-media-status") return clubMedia;
      if (name === "react/jsx-runtime") return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      if (name === "./DancerPhotoPanel") return mapping;
      if (name === "./dancer-main-photo-selection") return { dancerMainPhotoSelection };
      if (name === "./media-preparation-progress") return preparationProgress;
      if (name === "./DancerMediaPreparationProgress") return { default: 'PreparationProgress' };
      if (name === "./media-upload-feedback") return { mediaUploadError };
      if (name === "./DancerUploadFeedback") return { DancerUploadsSavedNotice: "UploadsSavedNotice", usePendingUploadNotice() {} };
      if (name === '@/src/lib/dancr/media-review-label') return mediaReview;
      if (name === './dashboard-session') return {
        readSession: () => ({ account: { id: 'owner' } }),
        requestDancerPhotosJson: async request => { deletes.push(JSON.parse(request.body)); if (removeFails) throw Error('Deletion unavailable'); return { ok: true }; },
        requestDancerProfileJson: async () => ({ profile }),
      };
      if (name === "./DancerSavedPhotoCrop") return { default: "SavedCrop" };
      if (name === "./DancerChooseMainPhoto") return { default: "ChooseMain" };
      if (name === "./DancerMediaRetryButton") return { default: "MediaRetry" };
      if (name === "./DancerMediaUploadRules") return { default: "MediaUploadRules" };
      if (name === "./DancerPhotoControls") return { default: "PhotoControls" };
      if (name === "./DancerPhotoPreview") return { default: "img" };
      if (name === "./main-profile-photo-upload") return { uploadMainProfilePhoto: async (...args) => { uploads.push(args); return result; } };
      if (name.endsWith(".css")) return {};
      throw new Error(name);
    },
  });
  function render() {
    cursor = 0;
    tree = exports.DancerMainPhotoPanel({ profile, onboarding, inline, clubStatuses, clubMedia: selectedClubMedia, onProfileChange: next => { profile = next; } });
  }
  const nodes = (node = tree) => !node || typeof node !== "object" ? [] : [node, ...[node.props?.primary, node.props?.children].flat(Infinity).filter(Boolean).flatMap(child => nodes(child))];
  render();
  return {
    uploads, deletes,
    get image() { return nodes().find(node => node.type === "img"); },
    get button() { return nodes().find(node => node.type === "button" && !node.props.className?.includes('dancer-photo-edit-target')); },
    get target() { return nodes().find(node => node.props.className?.includes('dancer-photo-edit-target')); },
    get controls() { return nodes().find(node => node.type === 'PhotoControls'); },
    get actions() { return nodes().filter(node => node.type === 'button' && !node.props.className?.includes('dancer-photo-edit-target')); },
    get choices() { return nodes().filter(node => node.type === 'ChooseMain'); },
    tapPhoto() { this.target.props.onClick(); render(); },
    connectInput(click) { nodes().find(node => node.type === 'input').props.ref.current = { click }; },
    get crop() { return nodes().find(node => node.type === "SavedCrop"); },
    get status() { return nodes().find(node => node.props?.className === "dancer-main-photo-status").props.children; },
    get progress() { return nodes().find(node => node.type === 'PreparationProgress'); },
    get reviewRetry() { return nodes().find(node => node.type === 'MediaRetry'); },
    get badge() { return nodes().find(node => node.props?.className === 'dancer-main-photo-state').props.children; },
    get badgeStatus() { return nodes().find(node => node.props?.className === 'dancer-main-photo-state').props['data-media-status']; },
    get draftHint() { return nodes().find(node => node.props?.className === 'dancer-main-photo-batch-hint')?.props.children; },
    update(next) { profile = next; render(); },
    cancel() { nodes().find(node=>node.type==='button'&&node.props.children==='Cancel').props.onClick();render(); },
    async settle() { await new Promise(resolve=>setImmediate(resolve));render(); },
    async remove() { nodes().find(node => node.type === 'button' && /Remove/.test(node.props.children)).props.onClick(); await new Promise(resolve => setImmediate(resolve)); render(); },
    async upload() {
      nodes().find(node => node.type === "input").props.onChange({ target: { files: [new File(["photo"], "main.jpg", { type: "image/jpeg" })], value: "" } });
      await new Promise(resolve => setImmediate(resolve));
      render();
    },
  };
}

test("a first main upload appears in the main slot while awaiting approval, including after reload", async () => {
  const profile = { pending_photo_reviews: [pending] };
  const ui = fixture({}, { decision: "review", profile });
  await ui.upload();
  for (const view of [ui, fixture(profile)]) {
    assert.equal(view.image.props.src, pending.previewUrl);
    assert.equal(view.image.props.alt, "Main photo awaiting review");
    assert.equal(view.button.props.children, "Remove");
    assert.equal(view.button.props['aria-label'], "Remove pending main photo");
    assert.equal(view.button.props.disabled, false);
    assert.equal(view.crop, undefined);
    assert.equal(view.badge, 'Awaiting final approval');
    assert.equal(view.status, '');
  }
  ui.update({ dancer_photos: [main] });
  assert.equal(ui.image.props.src, main.imageUrl);
  assert.equal(ui.button.props.disabled, false);
  assert.ok(ui.crop);
  assert.equal(ui.badge, 'Approved');
  assert.doesNotMatch(ui.status, /awaiting approval/);
});

test('club rejection replaces the waiting label and unlocks main photo replacement', () => {
  const ui = fixture({ pending_photo_reviews: [pending] }, undefined, { clubStatuses: [
    { id: pending.id, kind: 'photo', venueId: 'club', venueName: 'Spearmint Rhino', status: 'rejected' },
  ] });
  assert.equal(ui.badge, 'Not approved — choose another picture');
  assert.equal(ui.target.props['data-needs-attention'], true);
  assert.equal(ui.target.props.disabled, false);
  assert.equal(ui.controls.props.primary.props.children, 'Replace');
});

test('main-photo Cancel aborts a transfer while preserving the current approved photo', async () => {
  let finish;const ui=fixture({dancer_photos:[main]},new Promise(resolve=>{finish=resolve;}));
  await ui.upload();ui.cancel();assert.equal(ui.uploads[0][1].signal.aborted,true);
  finish({decision:'moderating',profile:{pending_photo_reviews:[pending]}});await ui.settle();
  assert.equal(ui.image.props.src,main.imageUrl);assert.equal(ui.status,'Upload canceled.');
});

test('main-photo Cancel during server checks keeps the receipt available for deletion', async () => {
  let finish;const ui=fixture({dancer_photos:[main]},new Promise(resolve=>{finish=resolve;}));
  await ui.upload();const options=ui.uploads[0][1];options.onUploadProgress(100);await ui.settle();ui.cancel();
  assert.equal(options.signal.aborted,false);assert.equal(options.isCanceled(),true);
  finish({decision:'canceled',profile:{dancer_photos:[main]}});await ui.settle();
  assert.equal(ui.image.props.src,main.imageUrl);assert.equal(ui.status,'Upload canceled.');
});

test('main photo keeps Uploading through transfer and processing until a saved draft is ready', async () => {
  let finish;
  const club = { statuses: [], submissionDrafts: [{ id: pending.id, kind: 'photo' }] };
  const ui = fixture({}, new Promise(resolve => { finish = resolve; }), { selectedClubMedia: club });
  await ui.upload();
  const options = ui.uploads[0][1];
  options.onUploadProgress(50); await ui.settle();
  assert.ok(ui.progress); assert.equal(ui.badge, 'Uploading…');
  options.onUploadProgress(100); await ui.settle();
  assert.ok(ui.progress); assert.equal(ui.badge, 'Uploading…');
  finish({ decision: 'moderating', profile: { pending_photo_reviews: [{ ...pending, status: 'moderating' }] } });
  await ui.settle();
  assert.ok(ui.progress); assert.equal(ui.badge, 'Uploading…');
  ui.update({ pending_photo_reviews: [pending] });
  assert.equal(ui.progress, undefined); assert.equal(ui.badge, 'Ready to submit');
});

test('replacing a processing or failed main photo restores the upload indicator', async () => {
  for (const status of ['moderating', 'error']) {
    let finish;
    const ui = fixture({ pending_photo_reviews: [{ ...pending, status }] }, new Promise(resolve => { finish = resolve; }));
    await ui.upload(); assert.ok(ui.progress);
    ui.uploads[0][1].onUploadProgress(50); await ui.settle();
    assert.ok(ui.progress); assert.equal(ui.badge, 'Uploading…');
    finish({ decision: 'review', profile: { pending_photo_reviews: [pending] } }); await ui.settle();
    assert.equal(ui.progress, undefined);
  }
});

test("a pending main replacement previews privately without changing the approved profile data", () => {
  const profile = { dancer_photos: [main], pending_photo_reviews: [pending] };
  const ui = fixture(profile);
  assert.equal(ui.image.props.src, pending.previewUrl);
  assert.equal(profile.dancer_photos[0], main);
  ui.update({ dancer_photos: [main] });
  assert.equal(ui.image.props.src, main.imageUrl);
});

test('main photo waiting for Club approval offers only Remove and blocks replacement', async () => {
  const ui = fixture({ dancer_photos: [main], pending_photo_reviews: [pending] });
  assert.equal(ui.controls, undefined);
  assert.equal(ui.choices.length, 0);
  assert.equal(ui.target.props.disabled, true);
  assert.equal(ui.button.props.children, 'Remove');
  assert.equal(ui.badge, 'Awaiting final approval');
  await ui.upload();
  assert.equal(ui.uploads.length, 0);
});

test("pending gallery photos do not occupy or disable the main photo slot", () => {
  const ui = fixture({ dancer_photos: [main], pending_photo_reviews: [{ ...pending, is_primary: false, sort_order: 2 }] });
  assert.equal(ui.image.props.src, main.imageUrl);
  assert.equal(ui.button.props.disabled, false);
  assert.ok(ui.crop);
});

test("a main upload identified by its upload context still appears in the main slot", () => {
  const ui = fixture({ pending_photo_reviews: [{ ...pending, is_primary: undefined, upload_context: "main_profile_photo" }] });
  assert.equal(ui.image.props.src, pending.previewUrl);
});

test('choosing another processing main photo preserves the approved replacement identity', async () => {
  const ui = fixture({ dancer_photos: [main], pending_photo_reviews: [{ ...pending, status: 'moderating' }] }, { decision: 'review', profile: { pending_photo_reviews: [pending] } });
  await ui.upload();
  assert.equal(ui.uploads.length, 1);
  assert.equal(ui.uploads[0][1].replacementPhotoId, 'main');
  assert.equal(ui.uploads[0][1].pendingReviewId, 'review');
});

test('moderation work and delays use the same labels as the media library', () => {
  for (const [status, label] of [['moderating', 'Uploading…'], ['error', 'Review delayed'], ['pending_review', 'Awaiting final approval']]) {
    const ui = fixture({ pending_photo_reviews: [{ ...pending, status }] });
    assert.equal(ui.badge, label);
    assert.equal(Boolean(ui.progress), status === 'moderating', 'only active preparation shows the upload indicator');
    assert.equal(Boolean(ui.reviewRetry), status === 'error');
    assert.equal(Boolean(ui.target.props['data-needs-attention']), status === 'error');
  }
});

test('a rejected main photo shows the reason and preserves the current photo', async () => {
  const ui = fixture({ dancer_photos: [main] }, { decision: 'rejected', reasonCodes: ['multiple_people_detected'] });
  await ui.upload();
  assert.match(ui.status, /Not approved/);
  assert.doesNotMatch(ui.status, /Multiple people/);
  assert.equal(ui.status, 'Not approved — choose another picture');
  assert.equal(ui.progress, undefined);
  assert.equal(ui.image.props.src, main.imageUrl);
});

test('removing a pending main photo restores the approved photo; cancellation and failure preserve it', async () => {
  for (const options of [{}, { confirm: false }, { removeFails: true }]) {
    const ui = fixture({ dancer_photos: [main], pending_photo_reviews: [pending] }, undefined, options);
    await ui.remove();
    if (options.confirm === false) assert.equal(ui.deletes.length, 0);
    else assert.deepEqual(ui.deletes, [{ photoId: 'review' }]);
    assert.equal(ui.image.props.src, options.confirm === false || options.removeFails ? pending.previewUrl : main.imageUrl);
    assert.equal(ui.button.props.disabled, false);
  }
});

test('a legacy pending photo row is replaced by identity instead of automatically deleted', async () => {
  const ui = fixture({ dancer_photos: [{ ...main, review_status: 'pending' }] }, { decision: 'approved', profile: { dancer_photos: [main] } });
  await ui.upload();
  assert.equal(ui.uploads[0][1].replacementPhotoId, 'main');
  assert.equal(ui.uploads[0][1].pendingReviewId, undefined);
});

test('empty main target opens upload and an existing photo opens the compact editing menu', () => {
  const empty = fixture();let opened = 0;
  empty.connectInput(() => opened++);empty.tapPhoto();
  assert.equal(opened, 1);
  assert.equal(empty.target.props['data-empty'], true);
  assert.equal(empty.controls.props.hidden, true);
  const saved = fixture({ dancer_photos: [main] });saved.tapPhoto();
  assert.equal(saved.target.props['data-empty'], false);
  assert.equal(saved.controls.props.hidden, false);
  assert.equal(saved.controls.props.compact, true);
  assert.equal(saved.controls.props.openRequested, 1);
});

test('main photo choices use approved uploaded photos and keep pending photos out of the picker', () => {
  const ui = fixture({ dancer_photos: [main, { ...main, id:'gallery', is_primary:false }], pending_photo_reviews: [{ ...pending, is_primary:false }] });
  assert.equal(ui.choices.length, 1);
  assert.equal(ui.choices[0].props.photo.id, 'gallery');
  assert.ok(ui.choices[0].props.thumbnail);
  assert.equal(ui.uploads.length, 0);
});

test('removing the main photo leaves its slot empty even with an approved gallery, including after reload', async () => {
  const gallery = { ...main, id: 'gallery', imageUrl: '/gallery.jpg', is_primary: false };
  const ui = fixture({ dancer_photos: [main, gallery] });
  await ui.remove();
  assert.deepEqual(ui.deletes, [{ photoId: 'main' }]);
  for (const view of [ui, fixture({ dancer_photos: [gallery] })]) {
    assert.equal(view.target.props['aria-label'], 'Add main photo');
    assert.equal(view.target.props['data-empty'], true);
    assert.equal(view.controls.props.hidden, true);
    assert.equal(view.badge, 'Required');
    assert.equal(view.choices.length, 1);
    assert.equal(view.uploads.length, 0);
  }
});

const clubContext = (statuses, extra = {}) => ({ filterToClub: true, selectedClub: { id: 'club-b', name: 'Club B' }, error: '', statuses, ...extra });
const clubRow = (id, extra = {}) => ({ id, kind: 'photo', venueId: 'club-b', status: 'approved', submissionState: 'approved', isMain: false, ...extra });
const clubMain = { ...main, id: 'club-main', imageUrl: '/club-main.jpg', is_primary: false, sort_order: 1 };

test('the main uploader edits the selected club main and offers only that club’s approved photos', async () => {
  const gallery = { ...main, id: 'gallery', is_primary: false, sort_order: 2 };
  const draft = { ...main, id: 'draft', is_primary: false, sort_order: 3 };
  const selectedClubMedia = clubContext([clubRow('main', { venueId: 'club-a', isMain: true }), clubRow('club-main', { isMain: true }), clubRow('gallery'), clubRow('draft', { submissionState: 'draft' })]);
  const ui = fixture({ dancer_photos: [main, clubMain, gallery, draft], pending_photo_reviews: [pending] }, undefined, { selectedClubMedia });
  assert.equal(ui.image.props.src, '/club-main.jpg');
  assert.deepEqual(ui.choices.map(choice => choice.props.photo.id), ['gallery']);
  assert.equal(ui.crop.props.photo.isPrimary, true);
  assert.equal(ui.controls.props.compact, false, 'Change remains visible without opening a menu');
  await ui.upload();
  assert.equal(ui.uploads[0][1].replacementPhotoId, 'club-main');
  assert.equal(ui.uploads[0][1].pendingReviewId, undefined, 'another club’s pending main is never replaced');
});

test('a draft main photo stays editable until the shared batch is submitted', async () => {
  const selectedClubMedia = clubContext([clubRow('club-main', { isMain: true, submissionState: 'draft' })]);
  const ui = fixture({ dancer_photos: [main, clubMain] }, undefined, { selectedClubMedia });
  assert.equal(ui.image.props.src, '/club-main.jpg');
  assert.equal(ui.badge, 'Ready to submit');
  assert.equal(ui.button.props.children, 'Replace', 'saved drafts use the options menu for removal, without a duplicate Cancel action');
  assert.equal(ui.target.props.disabled, false);
  await ui.upload();
  assert.equal(ui.uploads[0][1].replacementPhotoId, 'club-main');
  selectedClubMedia.statuses[0].submissionState = 'pending';
  ui.update({ dancer_photos: [main, clubMain] });
  assert.equal(ui.badge, 'Pending approval');
  assert.equal(ui.target.props.disabled, true);
});

test('signup offers direct replacement and a single confirmed removal for a draft main photo', async () => {
  const selectedClubMedia = { statuses: [], submissionDrafts: [{ id: pending.id, kind: 'photo' }] };
  for (const confirm of [false, true]) {
    const ui = fixture({ pending_photo_reviews: [pending] }, undefined, { onboarding: true, selectedClubMedia, confirm });
    assert.equal(ui.controls, undefined);
    assert.deepEqual(ui.actions.map(button => button.props.children), ['Replace photo', 'Remove photo']);
    let pickerOpens = 0;
    ui.connectInput(() => { pickerOpens++; });
    ui.button.props.onClick();
    ui.tapPhoto();
    assert.equal(pickerOpens, 2);
    await ui.remove();
    assert.deepEqual(ui.deletes, confirm ? [{ photoId: pending.id }] : []);
    assert.equal(ui.image?.props.src, confirm ? undefined : pending.previewUrl);
  }
});

test('signup keeps approved photo tools and offers Cancel during replacement', async () => {
  let finish;
  const ui = fixture({ dancer_photos: [main, { ...main, id: 'other', is_primary: false }] },
    new Promise(resolve => { finish = resolve; }), { onboarding: true });
  assert.ok(ui.crop);
  assert.equal(ui.choices.length, 1);
  await ui.upload();
  assert.deepEqual(ui.actions.map(button => button.props.children), ['Cancel']);
  assert.equal(ui.uploads[0][1].replacementPhotoId, main.id);
  ui.cancel();
  finish(null);
  await ui.settle();
  assert.equal(ui.image.props.src, main.imageUrl);
  assert.ok(ui.crop);
});

test('setup main photo follows the current batch without a conflicting saved hint',()=>{
 const selectedClubMedia={error:'',statuses:[],filterToClub:false};
 const ui=fixture({pending_photo_reviews:[pending]},undefined,{selectedClubMedia,onboarding:true});
 assert.equal(ui.badge,'Checking…');
 assert.equal(ui.badgeStatus,'checking');
 selectedClubMedia.submissionDrafts=[{id:pending.id,kind:'photo'}];ui.update({pending_photo_reviews:[pending]});
 assert.equal(ui.badge,'Ready for review');assert.equal(ui.draftHint,undefined);
 assert.equal(ui.badgeStatus,'draft');
 selectedClubMedia.submissionDrafts=[];ui.update({pending_photo_reviews:[pending]});
 assert.equal(ui.badge,'Awaiting approval');
 assert.equal(ui.badgeStatus,'pending');
 assert.equal(ui.target.props.disabled,true);
 assert.deepEqual(ui.actions.map(button=>button.props.children),['Remove photo']);
 ui.update({pending_photo_reviews:[{...pending,status:'moderation_error'}]});
 assert.equal(ui.badge,'Review delayed');
 assert.equal(ui.badgeStatus,'delayed');
 assert.ok(ui.reviewRetry);
 assert.equal(ui.button.props.children,'Replace photo');
});

test('the full editor retains its draft and pending labels',()=>{
 const selectedClubMedia={error:'',statuses:[],filterToClub:false,submissionDrafts:[{id:pending.id,kind:'photo'}]};
 const ui=fixture({pending_photo_reviews:[pending]},undefined,{selectedClubMedia});
 assert.equal(ui.badge,'Ready to submit');assert.equal(ui.target.props.disabled,false);
 assert.equal(ui.draftHint,'Saved. Submit with your other media.');
 assert.equal(ui.button.props.children,'Remove photo');
 selectedClubMedia.submissionDrafts=[];ui.update({pending_photo_reviews:[pending]});
 assert.equal(ui.badge,'Pending approval');assert.equal(ui.target.props.disabled,true);
});

test('missing, loading and failed club selections cannot display or replace the global main', async () => {
  for (const extra of [{ selectedClub: null }, { loading: true }, { error: 'Offline' }]) {
    const ui = fixture({ dancer_photos: [main] }, undefined, { selectedClubMedia: clubContext([clubRow('main', { isMain: true })], extra) });
    assert.equal(ui.image, undefined);
    assert.equal(ui.target.props.disabled, true);
    await ui.upload();
    assert.equal(ui.uploads.length, 0);
  }
});

test('an empty club main slot offers Add and does not inherit an explicitly unselected global main', () => {
  const ui = fixture({ dancer_photos: [main] }, undefined, { selectedClubMedia: clubContext([clubRow('main')]) });
  assert.equal(ui.image, undefined);
  assert.equal(ui.controls.props.hidden, false);
  assert.equal(ui.controls.props.primary.props['aria-label'], 'Add main photo');
  assert.equal(ui.choices.length, 1);
});

test('the full dashboard offers direct main photo controls and only approved choices at the selected club',()=>{
 const selectedClubMedia={filterToClub:true,selectedClub:{id:'club',name:'Test Club'},statuses:[
   {id:main.id,venueId:'club',kind:'photo',status:'approved',isMain:true},
   {id:'other',venueId:'elsewhere',kind:'photo',status:'approved',isMain:false},
 ]};
 const ui=fixture({dancer_photos:[main,{...main,id:'other',is_primary:false}]},undefined,{inline:true,selectedClubMedia});
 assert.equal(ui.controls,undefined);
 assert.equal(ui.choices.length,0);
 assert.ok(ui.crop);
 assert.deepEqual(ui.actions.map(b=>b.props.children),['Replace photo','Remove photo']);
 let clicks=0;
 ui.connectInput(()=>clicks++);
 ui.actions[0].props.onClick();
 assert.equal(clicks,1);
 assert.equal(ui.deletes.length,0);
});
