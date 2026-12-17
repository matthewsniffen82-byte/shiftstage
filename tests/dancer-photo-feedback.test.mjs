import { refreshButtonModule } from './helpers/refresh-button.mjs';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { mediaReview } from "./helpers/media-review-label.mjs";
import { preparePhotoUpload } from "../app/dashboard/prepare-photo-upload.ts";
import { MEDIA_UPLOAD_CONCURRENCY, runMediaUploadBatch } from "../app/dashboard/media-upload-batch.ts";
import { createMediaUploadCancellation } from "../app/dashboard/media-upload-cancellation.ts";
import { createPhotoCropQueue } from "../app/dashboard/photo-upload-crop-queue.ts";
import { mediaBatchSummary, mediaUploadError } from "../app/dashboard/media-upload-feedback.ts";
import { dancerAvatarPreview } from "../app/dashboard/dancer-avatar-preview.ts";
import { createMediaStatusCoordinator } from "../src/lib/media-status-coordinator.ts";

const dashboardSource = name => readFileSync(new URL(`../app/dashboard/${name}.tsx`, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const photoSource = dashboardSource("DancerPhotoPanel");
const compile = text => ts.transpileModule(text, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const code = compile(photoSource.slice(photoSource.indexOf("export function DancerPhotoPanel")));
const jsx = { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
function loadFeedback(name) {
  const exports = {};
  runInNewContext(compile(dashboardSource(name)), {
    exports, require: id => id === "react/jsx-runtime" ? jsx : id === "react" ? { createContext: value => value, useContext: context => context } : {},
  });
  return exports;
}
const { DancerUploadProgress, DancerUploadSummary } = loadFeedback("DancerUploadFeedback");
const DancerPendingMediaGrid = loadFeedback("DancerPendingMediaGrid").default;
const empty = [];
const approved = (id = "saved", sort = 1, primary = false) => ({ id, imageUrl: `/${id}.jpg`, review_status: "approved", sort_order: sort, is_primary: primary });
const pending = (id = "review", sort = 1) => ({ id, previewUrl: `/${id}.jpg`, sort_order: sort });

// Exercise the real upload handlers, state updates, and profile mapping without uploading user data.
function photoHarness({ uploadOnly = false, profile = {}, crop = async file => file, pin = async (_kind, id, pinned) => ({ id, isPinned: pinned }), post = async () => ({ decision: "review", moderationRecordId: "review", photo: { id: "review", sortOrder: 1 } }), read = async () => ({ profile: { dancer_photos: [approved()] } }) } = {}) {
  const slots = [], posts = [], reads = [], profiles = [], pins = [], crops = [], previews = [], revoked = [];
  let cursor = 0, effects = [], dirty = true, tree;
  const exports = {};
  runInNewContext(code, {
    preparePhotoUpload, mediaBatchSummary, mediaUploadError, MEDIA_UPLOAD_CONCURRENCY, runMediaUploadBatch, createMediaUploadCancellation, createPhotoCropQueue, RefreshButton: refreshButtonModule.default,
    DancerUploadProgress, DancerUploadSummary, DancerPendingMediaGrid, DancerUploadGrid: "UploadGrid", DancerPhotoBatchChoice: "BatchChoice",
    DANCER_PHOTOS_KEEP_OPEN_EVENT: "photos-open", readDancerMediaEditorVenue: () => null, usePendingUploadNotice() {},
    exports, ...mediaReview, MAX_DANCER_PROFILE_PHOTOS: 30, MIN_DANCER_ONBOARDING_PHOTOS: 3, DancerRejectedUploadNotice: "RejectedUploadNotice", DancerUploadDisclosure: "UploadDisclosure", DancerMediaUploadRules: "MediaUploadRules", DancerMediaRetryButton: "MediaRetryButton", DancerMediaPinButton: "MediaPinButton", DancerInternalMainPhotoPicker: "InternalMainPhotoPicker",
    requestDancerMediaPin: (...args) => { pins.push(args); return pin(...args); },
    cropProfilePhoto: (...args) => { crops.push(args); return crop(...args); },
    require: () => jsx,
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === "function" ? value(slots[index]) : value; dirty = true; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ||= { current: initial }; },
    useEffect(effect, deps) {
      const index = cursor++, previous = slots[index];
      if (!previous || deps.some((dep, i) => !Object.is(dep, previous.deps[i]))) {
        effects.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() }; });
      }
    },
    readSession: () => ({ accessToken: "fixture" }),
    requestDancerPhotosJson: options => { posts.push(options); return post(options); },
    requestDancerProfileJson: options => { reads.push(options); return read(options); },
    URL: { createObjectURL: () => { const url = `blob:fixture-${previews.length}`; previews.push(url); return url; }, revokeObjectURL: url => revoked.push(url) },
    FormData, AbortController, DOMException, Event, Error, crypto: globalThis.crypto,
    window: { dispatchEvent() {} }, confirmDashboardAction: async () => true,
  });
  function render() {
    for (let count = 0; dirty && count < 20; count++) {
      dirty = false; cursor = 0; effects = [];
      tree = exports.DancerPhotoPanel({ uploadOnly, profile, deletedPhotoIds: empty, deletedPhotoStoragePaths: empty, onProfileChange: next => profiles.push(next) });
      effects.forEach(effect => effect());
    }
    assert.equal(dirty, false, "photo updates must settle without looping");
  }
  function nodes(node = tree) {
    if (!node || typeof node !== "object") return [];
    if (typeof node.type === "function") return nodes(node.type(node.props) ?? null);
    return [node, ...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(child => nodes(child))];
  }
  render();
  return {
    posts, reads, profiles, pins, crops, previews, revoked, mapProfile: exports.dancerPhotoItemsFromProfile,
    get picker() { return nodes().find(node => node.type === "UploadDisclosure"); },
    get reviewsInsidePicker() { return nodes(this.picker).filter(node => node.props?.className?.startsWith("photo-review-card") || node.type === "RejectedUploadNotice"); },
    get pinButtons() { return nodes().filter(node => node.type === "MediaPinButton"); },
    get mainPhotoPicker() { return nodes().find(node => node.type === "InternalMainPhotoPicker"); },
    get notices() { return nodes().filter(node => node.type === "RejectedUploadNotice"); },
    get gridItems() { return nodes().find(node => node.type === "UploadGrid").props.items; },
    get cards() { return nodes().filter(node => node.type === "li" || node.type === "RejectedUploadNotice" || /^(photo-review-card|photo-saved-preview)/.test(node.props?.className || "")); },
    get pendingImages() { return this.cards.filter(card => card.type === "li").map(card => nodes(card).find(node => node.type === "img").props); },
    get labels() {
      return this.cards.map(card => {
        if (card.type === "li") return nodes(card).find(node => node.type === "img").props.alt;
        if (card.type === "RejectedUploadNotice") return card.props.label;
        return nodes(card).find(node => node.type === "strong").props.children;
      });
    },
    get statuses() {
      const pendingLabel = nodes().find(node => node.props?.className === "dancer-pending-media-heading")?.props.children;
      return this.cards.map(card => card.type === "li" ? pendingLabel : card.type === "RejectedUploadNotice" ? "Not approved" : nodes(card).find(node => node.type === "small").props.children);
    },
    get notes() { return nodes().filter(node => node.type === "em").map(node => node.props.children); },
    get reviewButtons() { return nodes().filter(node => node.type === "MediaRetryButton"); },
    get buttons() { return nodes().filter(node => node.type === "button"); },
    get replacements() { return nodes().filter(node => node.type === "input" && /^Replace photo/.test(node.props['aria-label'] || '')); },
    get progress() { return nodes().filter(node => node.props?.role === "progressbar" && node.props['aria-label'] !== 'Overall photo upload progress'); },
    get overallProgress() { return nodes().find(node => node.props?.['aria-label'] === 'Overall photo upload progress')?.props['aria-valuenow']; },
    get uploadedCount() { const summary = nodes().find(node => node.props?.className === 'dancer-upload-overall'); return summary && nodes(summary).find(node => node.type === 'small').props.children.join(''); },
    get uploadMessages() { return nodes().filter(node => node.props?.className === "photo-upload-status").map(node => node.props.children); },
    get uploadHint() { return Array.from(nodes().find(node => node.props?.className === "photo-upload-selection-hint").props.children).join(''); },
    select(files = [new File(["fixture"], "solo.jpg", { type: "image/jpeg" })], source = "gallery") {
      let selected;
      for (const input of nodes().filter(node => node.props.className === "photo-source-input")) {
        input.props.ref.current = { click: () => { selected = input; } };
      }
      const buttons = nodes().filter(node => node.props.className === "photo-source-action");
      assert.deepEqual(buttons.map(button => nodes(button).find(node => node.type === "strong").props.children), ["Gallery", "Camera"]);
      const button = buttons[source === "camera" ? 1 : 0];
      assert.equal(button.props.disabled, false);
      button.props.onClick();
      assert.equal(Boolean(selected.props.capture), source === "camera");
      selected.props.onChange({ target: { files, value: "" } });
      render();
      const batch = nodes().find(node => node.type === "BatchChoice");
      if (batch) { batch.props.onAdjust(); render(); }
    },
    updateProfile(next) { profile = next; dirty = true; render(); },
    close() { slots.forEach(slot => slot?.cleanup?.()); tree = null; },
    reopen() { slots.length = 0; dirty = true; render(); },
    async settle() { await new Promise(resolve => setImmediate(resolve)); render(); },
  };
}

test("selecting several photos crops each before uploading the batch", async () => {
  const ui = photoHarness();
  ui.select([new File(["first"], "first.jpg", { type: "image/jpeg" }), new File(["second"], "second.jpg", { type: "image/jpeg" })]);
  await ui.settle();
  assert.equal(ui.crops.length, 2);
  assert.deepEqual(ui.crops.map(args => [args[6].position, args[6].total]), [[1,2],[2,2]]);
  assert.equal(ui.posts.length, 2);
  assert.equal(ui.reads.length, 1);
  assert.deepEqual(await Promise.all(ui.posts.map(post => post.body.get("file").text())), ["first", "second"]);
  assert.equal(ui.buttons.filter(button => button.props.children === "Try again").length, 0);
});

test("batch crops open one at a time, upload confirmed bytes, and skip without blocking the next photo", async () => {
  const confirms=[], uploads=[];
  const ui=photoHarness({crop:()=>new Promise(resolve=>confirms.push(resolve)),
    post:()=>new Promise(resolve=>uploads.push(resolve))});
  const files=[1,2,3].map(i=>new File([`original-${i}`],`photo-${i}.jpg`,{type:'image/jpeg'}));
  ui.select(files);await ui.settle();
  assert.equal(confirms.length,1);assert.equal(ui.posts.length,0);
  const cropped=new File(['cropped-1'],'crop.jpg',{type:'image/jpeg'});
  confirms[0](cropped);await ui.settle();
  assert.equal(ui.posts.length,1);assert.equal(confirms.length,2,'next crop opens while the first upload is still pending');
  assert.equal(await ui.posts[0].body.get('file').text(),'cropped-1');
  confirms[1](null);await ui.settle();
  assert.equal(ui.posts.length,1);assert.equal(confirms.length,3);
  confirms[2](files[2]);await ui.settle();
  assert.equal(ui.posts.length,2);assert.equal(await ui.posts[1].body.get('file').text(),'original-3');
  assert.deepEqual(ui.crops.map(args=>[args[3],args[6].position,args[6].total]),[[9/16,1,3],[9/16,2,3],[9/16,3,3]]);
  uploads.forEach((resolve,i)=>resolve({decision:'moderating',moderationRecordId:`uploaded-${i}`}));await ui.settle();
});

test("Cancel uploads from the crop dialog prevents queued crop dialogs and all unconfirmed uploads", async () => {
  const ui=photoHarness({crop:(_file,signal)=>new Promise((_resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  })});
  ui.select([1,2,3].map(i=>new File(['image'],`photo-${i}.jpg`,{type:'image/jpeg'})));await ui.settle();
  assert.equal(ui.crops.length,1);ui.crops[0][6].onCancelBatch();await ui.settle();
  assert.equal(ui.posts.length,0);assert.equal(ui.crops.length,1);
  assert.deepEqual(ui.statuses, [], "unconfirmed photos never enter the upload grid");
  assert.deepEqual(ui.revoked.toSorted(), ui.previews.toSorted());
});

test("skipping a replacement crop preserves the saved photo and never deletes or uploads", async () => {
  const ui=photoHarness({crop:async()=>null,profile:{pending_photo_reviews:[{...pending('previous'),status:'moderation_error'}]}});
  ui.replacements[0].props.onChange({target:{files:[new File(['new'],'new.jpg',{type:'image/jpeg'})],value:''}});
  await ui.settle();assert.equal(ui.posts.length,0);
  assert.equal(ui.cards.length,1);assert.deepEqual(ui.statuses,['Review delayed']);
});

test("a failed cropped upload retries its confirmed bytes instead of cropping the original again", async () => {
  let attempts=0;
  const cropped=new File(['chosen-crop'],'chosen.jpg',{type:'image/jpeg'});
  const ui=photoHarness({crop:async()=>cropped,post:async()=>{
    if(++attempts===1)throw new Error('Connection lost.');
    return {decision:'moderating',moderationRecordId:'retried'};
  }});
  ui.select();await ui.settle();ui.buttons.find(button=>button.props.children==='Try again').props.onClick();await ui.settle();
  assert.equal(ui.crops.length,1);
  assert.deepEqual(await Promise.all(ui.posts.map(post=>post.body.get('file').text())),['chosen-crop','chosen-crop']);
  assert.equal(ui.posts[0].headers['idempotency-key'],ui.posts[1].headers['idempotency-key']);
});

test('Cancel during photo checks waits for its receipt, removes that upload and retains other photos', async () => {
  let finish;
  const ui=photoHarness({uploadOnly:true,profile:{dancer_photos:[approved()]},
    post:options=>options.method==='DELETE'?Promise.resolve({ok:true}):new Promise(resolve=>{finish=resolve;options.onUploadProgress(100);}),
    read:async()=>({profile:{dancer_photos:[approved()]}})});
  ui.select();await ui.settle();
  ui.buttons.find(button=>button.props.children==='Cancel').props.onClick();await ui.settle();
  assert.ok(ui.buttons.some(button=>button.props.children==='Canceling…'));
  finish({decision:'moderating',moderationRecordId:'new-upload'});await ui.settle();await ui.settle();
  assert.deepEqual(JSON.parse(ui.posts.find(post=>post.method==='DELETE').body),{photoId:'new-upload'});
  assert.equal(ui.cards.length,0);assert.equal(ui.revoked.length,1);
});

test('a restored processing photo has an enabled Remove button that deletes only its review', async () => {
  const ui=photoHarness({uploadOnly:true,profile:{dancer_photos:[approved()],pending_photo_reviews:[{...pending('stuck'),status:'moderating'}]},post:async()=>({ok:true})});
  const remove=ui.buttons.find(button=>button.props.children==='Remove');assert.ok(remove);assert.equal(remove.props.disabled,false);
  remove.props.onClick();await ui.settle();
  assert.deepEqual(JSON.parse(ui.posts[0].body),{photoId:'stuck'});assert.equal(ui.cards.length,0);
});

test("five photo uploads reserve selection order, show progress and queue extras until a slot opens", async () => {
  const releases = [];
  const names = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
  const ui = photoHarness({ uploadOnly: true,
    post: () => new Promise(resolve => releases.push(resolve)),
    read: async () => ({ profile: { dancer_photos: names.map((name, index) => approved(name, index + 1)) } }),
  });
  assert.equal(ui.uploadHint, 'Select photos, then keep all crops or adjust individually.');
  ui.select(names.map(name => new File([name], name + '.jpg', { type: 'image/jpeg' })));
  await ui.settle();
  assert.equal(ui.posts.length, 5, 'five uploads start while the sixth waits');
  assert.equal(ui.crops.length, 5, 'queued photos wait before opening their crop editor');
  ui.posts[0].onUploadProgress(43); ui.posts[1].onUploadProgress(100); await ui.settle();
  assert.deepEqual(ui.statuses, ['Uploading · 43%', 'Uploading', 'Uploading · 0%', 'Uploading · 0%', 'Uploading · 0%']);
  assert.deepEqual(ui.progress.map(bar => bar.props['aria-valuenow']), [43, undefined, 0, 0, 0]);
  assert.equal(ui.progress[0].props.children.props.style.width, '43%');
  assert.match(ui.progress[1].props.className, /is-indeterminate/, 'a completed transfer still needs a server receipt');
  assert.equal(ui.replacements.length, 0, 'active and queued uploads cannot be replaced');
  assert.equal(ui.reviewButtons.length, 0);
  assert.deepEqual(ui.buttons.filter(button => button.props.className !== 'photo-source-action is-disabled').map(button => button.props.children), ['Cancel uploads', ...Array(5).fill('Cancel')]);
  assert.deepEqual(ui.uploadMessages, [], 'each receipt already announces its upload status');
  releases[1]({ decision: 'approved', photo: approved('second', 2) }); await ui.settle();
  assert.equal(ui.posts.length, 6, 'the next upload does not wait for the first review');
  assert.equal(ui.crops.length, 6);
  assert.deepEqual(ui.posts.map(post => Number(post.body.get('sortOrder'))), [1, 2, 3, 4, 5, 6]);
  releases.slice(2).forEach((release, index) => release({ decision: 'approved', photo: approved(names[index + 2], index + 3) })); await ui.settle();
  assert.equal(ui.reads.length, 0, 'final refresh waits for all in-flight reviews');
  releases[0]({ decision: 'approved', photo: approved('first', 1) }); await ui.settle();
  assert.equal(ui.reads.length, 1);
  assert.equal(ui.cards.length, 0);
});

test("Cancel uploads stops photo transfers and queued files, preserves an active review, and allows retry", async () => {
  const releases = [];
  const ui = photoHarness({ uploadOnly: true,
    post: options => new Promise((resolve, reject) => {
      releases.push(resolve);
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    }),
    read: async () => ({ profile: { pending_photo_reviews: [{ ...pending('kept', 2), status: 'pending_review' }] } }),
  });
  ui.select(['first', 'second', 'third', 'fourth', 'fifth', 'sixth'].map(name => new File([name], name + '.jpg', { type: 'image/jpeg' })));
  await ui.settle();
  ui.posts[0].onUploadProgress(40); ui.posts[1].onUploadProgress(100); await ui.settle();
  ui.buttons.find(button => button.props.children === 'Cancel uploads').props.onClick();
  await ui.settle();
  assert.equal(ui.posts[0].signal.aborted, true);
  assert.equal(ui.posts[1].signal.aborted, false, 'completed transfer keeps its review response');
  assert.equal(ui.posts.length, 5, 'queued sixth file never starts');
  assert.ok(ui.posts.filter((_, index) => index !== 1).every(post => post.signal.aborted));
  ui.posts[0].onUploadProgress(100); await ui.settle();
  assert.deepEqual(ui.statuses, ['Upload canceled', 'Uploading', ...Array(3).fill('Upload canceled')]);
  releases[1]({ decision: 'review', photo: { id: 'kept', reviewStatus: 'pending', sortOrder: 2 } });
  await ui.settle();
  assert.deepEqual(ui.statuses, [...Array(4).fill('Upload canceled'), 'Awaiting final approval']);
  assert.equal(ui.progress.length, 0);
  const retry = ui.buttons.find(button => button.props.children === 'Try again');
  assert.equal(retry.props.disabled, false); retry.props.onClick(); await ui.settle();
  assert.equal(ui.posts.length, 6);
  assert.equal(ui.posts[5].signal.aborted, false);
  assert.equal(ui.posts[5].body.get('idempotencyKey'), ui.posts[0].body.get('idempotencyKey'));
  releases[5]({ decision: 'review', photo: { id: 'retry', reviewStatus: 'pending', sortOrder: 1 } });
  await ui.settle();
});

test('batch summary counts server receipts without an overall percentage or bar', async () => {
  const releases = [];
  const ui = photoHarness({ post: () => new Promise(resolve => releases.push(resolve)),
    read: async () => ({ profile: { pending_photo_reviews: [pending('one', 1), pending('two', 2)].map(photo => ({ ...photo, status: 'moderating' })) } }),
  });
  ui.select([1, 2].map(id => new File(['photo'], `${id}.jpg`, { type: 'image/jpeg' })));
  await ui.settle();
  assert.equal(ui.overallProgress, undefined);
  assert.equal(ui.uploadedCount, '0 of 2 uploaded');
  ui.posts[0].onUploadProgress(50); ui.posts[1].onUploadProgress(100); await ui.settle();
  assert.equal(ui.overallProgress, undefined);
  assert.equal(ui.uploadedCount, '0 of 2 uploaded', '100% transferred does not imply a saved photo');
  assert.equal(ui.progress.length, 2);
  assert.match(ui.progress[1].props.className, /is-indeterminate/);
  assert.equal(ui.progress[0].props['aria-valuenow'], 50);
  releases.forEach((release, index) => release({ decision: 'moderating', moderationRecordId: ['one', 'two'][index] }));
  await ui.settle(); assert.equal(ui.overallProgress, undefined);
  assert.equal(ui.uploadedCount, '2 of 2 uploaded');
  assert.equal(ui.progress.length, 0);
  ui.updateProfile({ pending_photo_reviews: [{ ...pending('one', 1), status: 'pending_review' }, { ...pending('two', 2), status: 'moderating' }] });
  assert.equal(ui.overallProgress, undefined);
  assert.equal(ui.uploadedCount, '2 of 2 uploaded');
  ui.updateProfile({ pending_photo_reviews: [{ ...pending('one', 1), status: 'pending_review' }], rejected_photo_reviews: [{ id: 'two', message: 'Multiple people' }] });
  assert.equal(ui.overallProgress, undefined);
  assert.deepEqual(ui.statuses, ['Not approved', 'Awaiting final approval']);
  ui.updateProfile({ dancer_photos: [approved('published-one', 1)], rejected_photo_reviews: [{ id: 'two', message: 'Multiple people' }] });
  assert.equal(ui.overallProgress, undefined, 'final approval cannot restore a completed upload bar');
  const restored = photoHarness({ profile: { pending_photo_reviews: [{ ...pending('restore'), status: 'moderating' }] } });
  assert.equal(restored.overallProgress, undefined);
  assert.equal(restored.uploadedCount, '1 of 1 uploaded');
});

test("camera and library photos can keep their original bytes after crop confirmation", async () => {
  for (const source of ["camera", "gallery"]) {
    const ui = photoHarness();
    ui.select([new File(["original-photo"], "solo.jpg", { type: "image/jpeg" })], source);
    await ui.settle();
    assert.equal(ui.crops.length, 1);
    assert.equal(ui.posts.length, 1);
    assert.equal(await ui.posts[0].body.get("file").text(), "original-photo");
    assert.equal(ui.posts[0].body.get("file").name, "solo.jpg");
  }
});

test("failed uploads reuse the confirmed crop without reopening the editor or changing the upload key", async () => {
  let attempts = 0;
  const ui = photoHarness({ post: async () => {
    if (++attempts === 1) throw new Error("Connection lost.");
    return { decision: "approved", photo: approved() };
  } });
  ui.select(); await ui.settle();
  ui.buttons.find(button => button.props.children === "Try again").props.onClick();
  await ui.settle();
  assert.equal(ui.crops.length, 1);
  assert.equal(ui.posts.length, 2);
  assert.equal(ui.posts[0].headers["idempotency-key"], ui.posts[1].headers["idempotency-key"]);
  assert.equal(await ui.posts[1].body.get("file").text(), "fixture");
  assert.deepEqual(ui.statuses, ["Approved"]);
});

test("empty or unsupported files show both errors without cropping or occupying upload slots", async () => {
  const ui = photoHarness();
  ui.select([new File([], "empty.jpg", { type: "image/jpeg" }), new File(["text"], "note.txt", { type: "text/plain" })]);
  await ui.settle();
  assert.equal(ui.crops.length, 0);
  assert.equal(ui.posts.length, 0);
  assert.deepEqual(ui.uploadMessages, ["That photo is empty. Choose another photo. Choose a JPEG, PNG, WebP, HEIC, or HEIF image."]);
  assert.equal(ui.gridItems.length, 0);
  assert.deepEqual(ui.revoked, ui.previews);
});

test("fresh approval replaces a locally checking photo even when the review and saved photo have different IDs", async () => {
  const ui = photoHarness();
  ui.select(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Approved"]);
  assert.equal(ui.cards[0].props.className, "photo-saved-preview is-approved");
  assert.deepEqual(ui.notes, []);
  assert.equal(ui.posts.length, 1);
  assert.equal(ui.buttons.some(button => button.props.children === "Try again"), false);
});

test("the Add photo box clears approved uploads while keeping them in the gallery", async () => {
  const ui = photoHarness({ uploadOnly: true, profile: { dancer_photos: [approved("existing")] }, post: async () => ({ decision: "approved", photo: approved() }) });
  assert.equal(ui.cards.length, 0);
  assert.equal(ui.pinButtons.length, 0);
  ui.select(); await ui.settle();
  assert.equal(ui.posts.length, 1);
  assert.equal(ui.profiles.length, 1);
  assert.equal(ui.cards.length, 0);
  assert.deepEqual(photoHarness({ profile: ui.profiles[0] }).statuses, ["Approved"]);
  assert.equal(ui.buttons.filter(button => button.props.className !== "photo-source-action").length, 0, "completed receipts cannot retry or remove saved photos");
  assert.equal(ui.progress.length, 0);
  assert.deepEqual(ui.revoked, [], "keep the local preview until the uploader closes");
  ui.updateProfile(ui.profiles[0]);
  assert.equal(ui.cards.length, 0, "profile refresh must not restore the approved receipt");
  ui.close();
  assert.deepEqual(ui.revoked, ui.previews);
  ui.reopen();
  assert.equal(ui.cards.length, 0, "reopening starts a new session even with saved photos");
});

test("the Add photo box clears an upload approved during the first profile refresh", async () => {
  const ui = photoHarness({ uploadOnly: true });
  ui.select(); await ui.settle();
  assert.equal(ui.cards.length, 0, "the published photo can have a different ID from its review");
  assert.deepEqual(photoHarness({ profile: ui.profiles[0] }).statuses, ["Approved"]);
});

test("pending upload cards disappear after approval with either the same or a new photo ID", async () => {
  for (const approvedId of ["review", "published"]) {
    const ui = photoHarness({ uploadOnly: true, read: async () => ({ profile: { pending_photo_reviews: [pending()] } }) });
    ui.select(); await ui.settle();
    assert.deepEqual(ui.statuses, ["Awaiting final approval"]);
    const refreshed = { dancer_photos: [approved(approvedId)], pending_photo_reviews: [pending("unrelated")] };
    ui.updateProfile(refreshed);
    assert.equal(ui.cards.length, 1, "the unrelated review remains in the upload area");
    assert.deepEqual(ui.statuses, ["Awaiting final approval"]);
    assert.deepEqual(photoHarness({ profile: refreshed }).statuses, ["Awaiting final approval", "Approved"]);
    assert.equal(ui.posts.length, 1, "approval must not upload the photo again");
    assert.deepEqual(ui.revoked, [], "gallery previews remain valid until the uploader closes");
  }
});

test("mixed batches clear approvals while keeping unresolved photos in selection order", async () => {
  const releases = [];
  const ui = photoHarness({ uploadOnly: true, post: () => new Promise(resolve => releases.push(resolve)), read: async () => ({ profile: { dancer_photos: [approved()], pending_photo_reviews: [{ ...pending(), status: "pending_review" }] } }) });
  ui.select(["first", "second", "third"].map(name => new File([name], `${name}.jpg`, { type: "image/jpeg" })));
  await ui.settle();
  releases[0]({ decision: "approved", photo: approved() }); await ui.settle();
  assert.deepEqual(ui.statuses, ["Approved", "Uploading · 0%", "Uploading · 0%"]);
  assert.deepEqual(ui.labels, ["Photo 1", "Photo 2", "Photo 3"]);
  releases[1]({ decision: "rejected", moderationRecordId: "rejected", message: "Multiple people" }); await ui.settle();
  assert.deepEqual(ui.statuses, ["Approved", "Not approved", "Uploading · 0%"]);
  releases[2]({ decision: "review", photo: { id: "review", reviewStatus: "pending" } }); await ui.settle();
  assert.deepEqual(ui.statuses, ["Not approved", "Awaiting final approval"]);
  assert.deepEqual(ui.labels, ["second.jpg", "Photo 2"]);
  assert.equal(ui.gridItems.find(photo => photo.id === "rejected").note, "Multiple people");
  assert.deepEqual(ui.notes, []);
  assert.equal(ui.progress.length, 0);
  assert.equal(ui.buttons.filter(button => button.props.children === "Remove").length, 1);
  assert.deepEqual(ui.revoked, []);
  assert.equal(ui.notices.length, 1);
  assert.deepEqual(ui.pendingImages.map(image => image.src), [ui.previews[2]]);
  ui.close(); assert.deepEqual(ui.revoked, ui.previews);
  ui.reopen(); assert.equal(ui.cards.length, 0);
});

test("additional selections preserve results without counting completed receipts as occupied slots", async () => {
  const saved = Array.from({ length: 28 }, (_, index) => approved(`existing-${index}`, index + 1));
  let attempts = 0;
  const ui = photoHarness({ uploadOnly: true, profile: { dancer_photos: saved }, post: async () => {
    if (++attempts === 1) return { decision: "rejected", message: "Choose another photo." };
    const photo = approved(`new-${attempts}`, saved.length + 1); saved.push(photo);
    return { decision: "approved", photo };
  }, read: async () => ({ profile: { dancer_photos: [...saved] } }) });
  for (let i = 0; i < 3; i++) { ui.select(); await ui.settle(); }
  assert.equal(ui.posts.length, 3);
  assert.deepEqual(ui.statuses, ["Not approved"]);
  ui.select(); await ui.settle();
  assert.equal(ui.posts.length, 3, "the actual 30-photo library limit still applies");
});

test("a refresh failure preserves completed outcomes and retries only the failed photo in place", async () => {
  let attempts = 0;
  let refreshAvailable = false;
  const ui = photoHarness({ uploadOnly: true, post: async () => {
    if (++attempts === 1) return { decision: "approved", photo: approved() };
    if (attempts === 2) return { decision: "rejected", message: "Choose another photo." };
    if (attempts === 3) throw new Error("Connection lost.");
    return { decision: "approved", photo: approved("retried", 2) };
  }, read: async () => {
    if (!refreshAvailable) throw new Error("Unable to refresh uploaded photos.");
    return { profile: { dancer_photos: [approved(), approved("retried", 2)] } };
  } });
  ui.select(["first", "second", "third"].map(name => new File([name], `${name}.jpg`, { type: "image/jpeg" })));
  await ui.settle();
  assert.deepEqual(ui.statuses, ["Approved", "Not approved", "Upload failed"]);
  assert.deepEqual(ui.buttons.filter(button => button.props.className !== "photo-source-action").map(button => button.props["aria-label"] || button.props.children), ["Refresh photo library", "Try again", "Remove"]);
  ui.buttons.find(button => button.props.children === "Try again").props.onClick(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Approved", "Not approved", "Approved"]);
  assert.equal(ui.posts[2].headers["idempotency-key"], ui.posts[3].headers["idempotency-key"]);
  refreshAvailable = true;
  ui.buttons.find(button => button.props["aria-label"] === "Refresh photo library").props.onClick(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Not approved"]);
  assert.equal(ui.posts.length, 4, "refreshing never uploads approved photos again");
  assert.deepEqual(ui.labels, ["second.jpg"]);
  assert.deepEqual(ui.revoked, []);
});

test("closing during an upload aborts it and ignores its late result after reopening", async () => {
  let release;
  const ui = photoHarness({ uploadOnly: true, post: () => new Promise(resolve => { release = resolve; }) });
  ui.select(); await ui.settle();
  ui.close();
  assert.equal(ui.posts[0].signal.aborted, true);
  assert.deepEqual(ui.revoked, ui.previews);
  ui.reopen();
  release({ decision: "approved", photo: approved() }); await ui.settle();
  assert.equal(ui.cards.length, 0);
  assert.equal(ui.reads.length, 0);
  assert.equal(ui.profiles.length, 0);
});

test("the Add photo box retains failed upload feedback and retry", async () => {
  const ui = photoHarness({ uploadOnly: true, post: async () => { throw new Error("Connection lost."); } });
  ui.select(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Upload failed"]);
  assert.ok(ui.buttons.some(button => button.props.children === "Try again"));
});

test("saved pending and rejected photos stay separate after reopening", () => {
  const ui = photoHarness({ uploadOnly: true, profile: {
    dancer_photos: [approved()], pending_photo_reviews: [pending()],
    rejected_photo_reviews: [{ id: 'denied', message: 'Multiple people' }],
  } });
  assert.deepEqual(ui.statuses, ['Not approved', 'Awaiting final approval']);
  assert.equal(ui.notices[0].props.id, 'denied');
  assert.equal(ui.gridItems.find(photo => photo.id === 'denied').note, 'Not approved — choose another picture');
  assert.equal(ui.replacements.length, 0);
  assert.equal(ui.reviewButtons.length, 0, 'saved active checks do not offer Retry');
  assert.equal(ui.buttons.filter(button => button.props.children === 'Remove').length, 1);
  ui.close(); ui.reopen();
  assert.deepEqual(ui.statuses, ['Not approved', 'Awaiting final approval']);
  assert.equal(ui.pinButtons.length, 0);
});

test("an asynchronous rejection updates the same card and stays dismissed after refresh", async () => {
  const ui = photoHarness({ uploadOnly: true, read: async () => ({ profile: { pending_photo_reviews: [pending()] } }) });
  ui.select(); await ui.settle();
  ui.updateProfile({ rejected_photo_reviews: [{ id: 'review', message: 'Contact information' }] });
  assert.deepEqual(ui.statuses, ['Not approved']);
  assert.equal(ui.notices[0].props.id, 'review');
  assert.deepEqual(ui.notes, [], 'private review details stay out of the picker');
  ui.updateProfile({ rejected_photo_reviews: [{ id: "review", message: "Contact information" }] });
  assert.deepEqual(ui.statuses, ['Not approved']);
  ui.notices[0].props.onDismiss(); await ui.settle();
  assert.equal(ui.cards.length, 0);
  assert.deepEqual(ui.revoked, ui.previews);
  ui.updateProfile({ rejected_photo_reviews: [{ id: 'review', message: 'Stale refresh' }], pending_photo_reviews: [pending('other')] });
  assert.deepEqual(ui.statuses, ['Awaiting final approval'], 'stale data cannot restore a cleared rejection');
});

test('batch rejection cleanup removes every seen rejection from profile feedback without touching pending or approved photos', async () => {
  const ui = photoHarness({ uploadOnly: true, profile: { dancer_photos: [approved()], pending_photo_reviews: [pending()],
    rejected_photo_reviews: [{ id: 'first', message: 'First reason' }, { id: 'second', message: 'Second reason' }] } });
  ui.notices.forEach(notice => notice.props.onDismiss()); await ui.settle();
  assert.deepEqual(ui.statuses, ['Awaiting final approval']);
  assert.equal(ui.profiles.at(-1).rejected_photo_reviews.length, 0);
  assert.equal(ui.profiles.at(-1).dancer_photos.length, 1);
  ui.updateProfile(ui.profiles.at(-1)); ui.close(); ui.reopen();
  assert.deepEqual(ui.statuses, ['Awaiting final approval']);
});

test("a profile refresh retains a failed photo and replacement cancellation leaves it untouched", async () => {
  const ui = photoHarness({ uploadOnly: true, post: async () => { throw new Error('Connection lost.'); } });
  ui.select(); await ui.settle(); ui.updateProfile({});
  assert.deepEqual(ui.statuses, ['Upload failed']);
  ui.replacements[0].props.onChange({ target: { files: [], value: '' } });
  await ui.settle();
  assert.equal(ui.posts.length, 1);
  assert.deepEqual(ui.notes, ['Upload interrupted. Check your connection, then tap Retry.']);
  ui.updateProfile({});
  assert.equal(ui.replacements.length, 1);
});

test("delayed review replacement failure stays in the upload area and retries the new photo without deleting twice", async () => {
  let attempts = 0;
  const ui = photoHarness({ uploadOnly: true, profile: { pending_photo_reviews: [{ ...pending('waiting'), status: 'moderation_error' }] }, post: async options => {
    if (options.method === 'DELETE') return { ok: true };
    if (++attempts === 1) throw new Error('Connection lost.');
    return { decision: 'approved', photo: approved() };
  } });
  ui.replacements[0].props.onChange({ target: { files: [new File(['replacement'], 'new.jpg', { type: 'image/jpeg' })], value: '' } });
  await ui.settle();
  assert.deepEqual(ui.statuses, ['Upload failed']);
  assert.deepEqual(ui.posts.map(post => post.method), ['DELETE', 'POST']);
  ui.buttons.find(button => button.props.children === 'Try again').props.onClick(); await ui.settle();
  assert.deepEqual(ui.posts.map(post => post.method), ['DELETE', 'POST', 'POST']);
  assert.equal(await ui.posts[2].body.get('file').text(), 'replacement');
  assert.equal(ui.cards.length, 0);
});

test("a real pending replacement stays checking until the server approves it", async () => {
  const ui = photoHarness({ read: async () => ({ profile: { dancer_photos: [approved("old")], pending_photo_reviews: [pending()] } }) });
  ui.select(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Awaiting final approval", "Approved"]);
  assert.equal(ui.notes.length, 0);
  ui.updateProfile({ dancer_photos: [approved("replacement")] });
  assert.deepEqual(ui.statuses, ["Approved"]);
});

test("saved manual-review details stay on the grid item after reopening and clear on approval", () => {
  const profile = { pending_photo_reviews: [{ ...pending(), status: "pending_review", reason_codes: ["person_count_uncertain"] }] };
  const ui = photoHarness({ uploadOnly: true, profile });
  assert.match(ui.gridItems[0].note, /couldn't confirm that you are the only person/);
  ui.close(); ui.reopen();
  assert.match(ui.gridItems[0].note, /couldn't confirm that you are the only person/);
  ui.updateProfile({ dancer_photos: [approved()] });
  assert.deepEqual(ui.notes, []);
  assert.equal(ui.gridItems.length, 0);
});

test("initial and retried upload outcomes preserve their reasons when the library cannot supply one", async () => {
  const ui = photoHarness({ uploadOnly: true, post: async () => ({ decision: "moderation_error", moderationRecordId: "review", reasonCodes: ["branding_or_logo_uncertain"] }), read: async () => { throw new Error("Refresh unavailable."); } });
  ui.select(); await ui.settle();
  assert.match(ui.gridItems[0].note, /couldn't rule out branding, a logo/);
  assert.deepEqual(ui.notes, ['Processing paused. Tap Retry.']);
  ui.reviewButtons[0].props.onRetried({ result: { decision: "review", reasonCodes: ["person_count_uncertain"] } });
  await ui.settle();
  assert.match(ui.gridItems[0].note, /couldn't confirm that you are the only person/);
  assert.deepEqual(ui.statuses, ['Awaiting final approval']);
  assert.equal(ui.reviewButtons.length, 0, 'a successful retry stops offering retry once it reaches club approval');
});

test("the dashboard keeps same-position pending uploads and the current approved photo distinct", () => {
  const ui = photoHarness({ profile: {
    dancer_photos: [approved("current", 1)],
    pending_photo_reviews: [pending("first", 1), pending("second", 1)],
  } });
  assert.deepEqual(ui.statuses, ["Awaiting final approval", "Awaiting final approval", "Approved"]);
  assert.deepEqual(Array.from(ui.mapProfile({ pending_photo_reviews: [pending("first", 1), pending("second", 1)] }), item => item.id), ["first", "second"]);
  ui.updateProfile({ dancer_photos: [approved("current", 1), approved("published", 2)], pending_photo_reviews: [pending("first", 1)] });
  assert.deepEqual(ui.statuses, ["Awaiting final approval", "Approved", "Approved"]);
});

test("pending replacements stay manageable even when the approved library fills every slot", () => {
  const ui = photoHarness({ profile: {
    dancer_photos: Array.from({ length: 30 }, (_, index) => approved(`saved-${index}`, index + 1)),
    pending_photo_reviews: [pending("replacement", 1)],
  } });
  assert.equal(ui.cards.length, 31);
  assert.equal(ui.statuses.filter(status => status === "Awaiting final approval").length, 1);
});

test("club approval photos offer only Remove after upload and after reopening", async () => {
  let removed = false;
  const profile = { pending_photo_reviews: [{ ...pending(), status: 'pending_review' }] };
  const ui = photoHarness({ uploadOnly: true,
    post: async options => {
      if (options.method === 'DELETE') { removed = true; return { ok: true }; }
      return { decision: 'review', moderationRecordId: 'review', photo: { id: 'review', sortOrder: 1 } };
    }, read: async () => ({ profile: removed ? {} : profile }) });
  ui.select(); await ui.settle();
  assert.deepEqual(ui.statuses, ['Awaiting final approval']);
  assert.equal(ui.reviewButtons.length, 0);
  assert.equal(ui.replacements.length, 0);
  assert.deepEqual(ui.buttons.filter(node => node.props.className !== 'photo-source-action').map(node => node.props.children), ['Remove']);
  assert.equal(ui.buttons.find(node => node.props.children === 'Remove').props.disabled, false);
  assert.equal(ui.cards[0].type, 'li');
  ui.updateProfile(profile); ui.close(); ui.reopen();
  assert.equal(ui.reviewButtons.length, 0);
  assert.equal(ui.replacements.length, 0);
  assert.deepEqual(ui.statuses, ['Awaiting final approval']);
  ui.buttons.find(node => node.props.children === 'Remove').props.onClick(); await ui.settle();
  assert.equal(removed, true);
  assert.equal(JSON.parse(ui.posts.at(-1).body).photoId, 'review');
  assert.equal(ui.cards.length, 0);
});

test("both pending states keep their own cards and become approved after refresh", () => {
  const ui = photoHarness({ profile: {
    status: "approved",
    dancer_photos: [approved("first", 1)],
    pending_photo_reviews: [{ ...pending("waiting", 2), status: "pending_review" }, { ...pending("checking", 3), status: "moderating" }],
  } });
  assert.deepEqual(ui.statuses, ["Awaiting final approval", "Awaiting final approval", "Approved"]);
  assert.deepEqual(Array.from(ui.gridItems, photo => photo.moderationStatus), ["pending_review", "moderating"]);
  assert.equal(ui.pinButtons.length, 1, "unapproved uploads do not have library controls");
  ui.updateProfile({ dancer_photos: [approved("first", 1), approved("reviewed", 2)], pending_photo_reviews: [{ ...pending("checking", 3), status: "moderating" }] });
  assert.deepEqual(ui.statuses, ["Awaiting final approval", "Approved", "Approved"]);
  assert.equal(ui.pinButtons[1].props.available, true);
});

test("an accepted upload is never offered for retry after its profile refresh fails", async () => {
  const ui = photoHarness({ post: async () => ({ decision: "approved", photo: approved() }), read: async () => { throw new Error("Unable to refresh uploaded photos."); } });
  ui.select(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Approved"]);
  assert.equal(ui.buttons.some(button => button.props.children === "Try again"), false);
  assert.equal(ui.posts.length, 1);
});

test("a failed upload remains available for a deliberate retry", async () => {
  const ui = photoHarness({ post: async () => { throw new Error("Connection lost."); } });
  ui.select(); await ui.settle();
  assert.deepEqual(ui.statuses, ["Upload failed"]);
  assert.ok(ui.buttons.find(button => button.props.children === "Try again"));
  assert.equal(ui.reads.length, 0);
});

test("gallery uploads and photo management leave the shared main photo to its dedicated panel", () => {
  for (const uploadOnly of [true, false]) {
    const ui = photoHarness({ uploadOnly, profile: { avatarPhotoUrl: "/avatar.jpg", dancer_photos: [approved()] } });
    assert.equal(ui.mainPhotoPicker, undefined);
    assert.equal(ui.buttons.some(button => button.props.children === "Make main"), false);
  }
});

test("pinning a photo keeps it first across refreshes without changing the avatar or legacy slots", async () => {
  let savedPin = false;
  const first = approved("first", 0, true), second = { ...approved("second", 1), is_pinned: true };
  const ui = photoHarness({
    profile: { avatarPhotoUrl: "/avatar.jpg", dancer_photos: [first, { ...second, is_pinned: false }] },
    pin: async (_kind, id, pinned) => { savedPin = pinned; return { id, isPinned: pinned }; },
    read: async () => ({ profile: { avatarPhotoUrl: "/avatar.jpg", dancer_photos: [first, { ...second, is_pinned: savedPin }] } }),
  });
  assert.equal(ui.buttons.some(button => button.props.className === "photo-order-action"), false);
  const button = ui.pinButtons[1];
  button.props.onClick(); button.props.onClick();
  await ui.settle();
  assert.equal(ui.pins.length, 1);
  assert.deepEqual(ui.pins[0].slice(0, 3), ["photo", "second", true]);
  assert.equal(ui.pinButtons[0].props.pinned, true);
  assert.deepEqual(ui.labels, ["Photo 1", "Photo 2"]);
  assert.equal(ui.profiles[0].avatarPhotoUrl, "/avatar.jpg");
  assert.equal(ui.profiles[0].dancer_photos[0].is_primary, true);
  ui.updateProfile(ui.profiles[0]);
  assert.equal(ui.pinButtons[0].props.pinned, true);
  ui.pinButtons[0].props.onClick(); await ui.settle();
  assert.deepEqual(ui.pins[1].slice(0, 3), ["photo", "second", false]);
  assert.equal(ui.pinButtons[0].props.pinned, false);
});

test("failed pin requests leave the photo order intact and release the controls", async () => {
  const ui = photoHarness({ profile: { dancer_photos: [approved("first", 0, true), approved("second", 1)] }, pin: async () => { throw new Error("Connection lost."); } });
  ui.pinButtons[1].props.onClick(); await ui.settle();
  assert.equal(ui.pinButtons[1].props.pinned, false);
  assert.equal(ui.pinButtons[1].props.disabled, false);
  assert.equal(ui.reads.length, 0);
});

test("compact photo previews delete through the existing action without altering the avatar", async () => {
  const ui = photoHarness({
    profile: { avatarPhotoUrl: "/avatar.jpg", dancer_photos: [approved("delete-me")] },
    read: async () => ({ profile: { avatarPhotoUrl: "/avatar.jpg", dancer_photos: [] } }),
  });
  const trash = ui.buttons.find(button => button.props["aria-label"] === "Delete photo 1");
  assert.ok(trash);
  trash.props.onClick(); trash.props.onClick(); await ui.settle();
  assert.equal(ui.posts.length, 1);
  assert.equal(ui.posts[0].method, "DELETE");
  assert.deepEqual(JSON.parse(ui.posts[0].body), { photoId: "delete-me" });
  assert.equal(ui.cards.length, 0);
  assert.equal(ui.profiles[0].avatarPhotoUrl, "/avatar.jpg");
});

test("new pictures always append to the gallery without replacing a legacy primary photo", async () => {
  const ui = photoHarness({ profile: { dancer_photos: [approved("first", 0, true)] } });
  ui.select(); await ui.settle();
  assert.equal(ui.posts[0].body.get("isPrimary"), "false");
  assert.equal(ui.posts[0].body.get("replaceExisting"), "false");
  assert.equal(ui.posts[0].body.get("sortOrder"), "1");
});

const source = dashboardSource("DancerDashboardPanels");
const refreshSource = source.slice(source.indexOf("  const hasPendingAvatar ="), source.indexOf("  const refreshDancerProfile ="));
test("draft and approved profiles refresh pending photos with one visible-page request at a time", async () => {
  for (const effectiveStatus of ["draft", "approved"]) for (const moderationStatus of ["moderating", "pending_review"]) {
    const ui = photoHarness();
    const requests = [], listeners = new Map();
    let cleanup, tick, resolveRequest;
    const visibility = { visibilityState: "visible", addEventListener: (event, handler) => listeners.set(event, handler), removeEventListener: event => listeners.delete(event) };
    runInNewContext(compile(refreshSource), {
      profile: { pending_photo_reviews: [{ ...pending(), status: moderationStatus }] }, effectiveStatus, isApproved: effectiveStatus === "approved",
      dancerPhotoItemsFromProfile: ui.mapProfile, dancerAvatarPreview,
      useEffect: effect => { cleanup = effect(); },
      readSession: () => ({ accessToken: "fixture" }), AbortController, document: visibility,
      subscribeDancerMediaStatus: createMediaStatusCoordinator({
        visible: () => visibility.visibilityState === "visible", owner: () => "fixture",
        read: async () => ({ profile: "1", videos: "1", batch: "1" }),
        listen: fn => { visibility.addEventListener("visibilitychange", fn); return () => visibility.removeEventListener("visibilitychange"); },
        schedule(handler, delay) { assert.equal(delay, moderationStatus === 'moderating' ? 2000 : 15000); tick = handler; },
        cancel() { tick = undefined; },
      }),
      onProfileChange: next => ui.updateProfile(next),
      requestDancerProfileJson: options => { requests.push(options); return new Promise(resolve => { resolveRequest = resolve; }); },
    });
    await ui.settle();
    assert.equal(requests.length, 1);
    tick(); await ui.settle();
    assert.equal(requests.length, 1, "an in-flight refresh must not overlap");
    resolveRequest({ profile: { dancer_photos: [approved()] } }); await ui.settle();
    assert.deepEqual(ui.statuses, ["Approved"]);
    visibility.visibilityState = "hidden";
    tick(); await ui.settle();
    assert.equal(requests.length, 1, "hidden pages must not poll");
    cleanup();
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(tick, undefined);
    assert.equal(listeners.size, 0);
  }
});

test("settled photos alone do not start a background refresh loop", () => {
  const ui = photoHarness();
  for (const effectiveStatus of ["draft", "approved"]) {
    runInNewContext(compile(refreshSource), {
      profile: { dancer_photos: [approved()] }, effectiveStatus, isApproved: effectiveStatus === "approved",
      dancerPhotoItemsFromProfile: ui.mapProfile, dancerAvatarPreview, onProfileChange() {},
      useEffect: effect => assert.equal(effect(), undefined),
    });
  }
});

test("Cancel uploads drops an unconfirmed queued photo without starting a sixth transfer", async () => {
  const transfers=[];
  const ui=photoHarness({post:()=>new Promise(resolve=>transfers.push(resolve))});
  ui.select([1,2,3,4,5,6].map(i=>new File(["fixture"],`photo-${i}.jpg`,{type:"image/jpeg"})));await ui.settle();
  assert.equal(ui.cards.length,5);assert.equal(transfers.length,5);
  assert.equal(ui.buttons.filter(button=>button.props.children==="Cancel").length,5);
  ui.buttons.find(button=>button.props.children==="Cancel uploads").props.onClick();await ui.settle();
  transfers.forEach((resolve,i)=>resolve({decision:"moderating",moderationRecordId:`review-${i}`}));await ui.settle();
  assert.equal(transfers.length,5);
  assert.ok(ui.revoked.includes(ui.previews[5]));
});

test("a failed cancellation keeps the accepted photo receipt without offering another upload", async () => {
  let finish;
  const ui=photoHarness({post:options=>{
    if(options.method==="DELETE") throw new Error("Unable to cancel photo. Try again.");
    options.onUploadProgress(100);return new Promise(resolve=>{finish=resolve;});
  }});
  ui.select();await ui.settle();
  ui.buttons.find(button=>button.props.children==="Cancel").props.onClick();await ui.settle();
  finish({decision:"moderating",moderationRecordId:"accepted"});await ui.settle();
  assert.equal(ui.gridItems[0].id, "accepted");
  assert.ok(ui.buttons.some(button=>button.props.children==="Remove"));
  assert.equal(ui.buttons.some(button=>button.props.children==="Try again"),false);
  assert.ok(ui.notes.includes("Unable to cancel photo. Try again."));
  assert.equal(ui.posts.filter(post=>post.method==="POST").length,1);
});
