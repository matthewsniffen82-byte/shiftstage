import * as clubMedia from '../src/lib/dancr/club-media-status.ts';
import { stableVideo } from './helpers/stable-video-component.mjs';
import assert from "node:assert/strict";
import { readFileSync } from "./helpers/dashboard-test-fs.mjs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { mediaReview } from "./helpers/media-review-label.mjs";
import { loadMediaRetryComponent } from "./helpers/media-retry-component.mjs";
import * as mediaLimits from "../src/lib/dancr/media-limits.ts";
import * as preparationProgress from "../app/dashboard/media-preparation-progress.ts";
import { loadMediaPreparationComponent } from "./helpers/media-preparation-component.mjs";

const source = readFileSync(new URL("../app/dashboard/DancerProfileMediaUploads.tsx", import.meta.url), "utf8");
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText;
const requireTest = createRequire(import.meta.url);
const retryButton = loadMediaRetryComponent();
const preparationComponent = loadMediaPreparationComponent();
const thumbnail = {};
const pinButton = {};
const viewer = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../app/dashboard/DancerMediaViewer.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: viewer, require: name => name === "../components/StableVideo" ? stableVideo : requireTest(name) });
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../app/dashboard/DancerMediaPinButton.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: pinButton, require: requireTest });
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../app/dashboard/DancerVideoThumbnail.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: thumbnail, require: name => name === "./dancer-profile-media-sync" ? {} : requireTest(name) });
const staticHooks = { ...React, useState: initial => [typeof initial === "function" ? initial() : initial, () => {}], useRef: initial => ({ current: initial }), useEffect() {} };
function loadUploads({ hooks = staticHooks, api = {}, confirm = () => false, announce = () => {} } = {}) {
  const exports = {};
  vm.runInNewContext(code, { exports, AbortController, Error, require: name => name === "../components/dashboard-dialog" ? { confirmDashboardAction: confirm } : name === "./DancerMediaPreparationProgress" ? preparationComponent : name === "./media-preparation-progress" ? preparationProgress : name === "@/src/lib/dancr/club-media-status" ? clubMedia : name === "@/src/lib/dancr/media-limits" ? mediaLimits : name === "./DancerMediaRetryButton" ? retryButton : name === "@/src/lib/dancr/media-review-label" ? mediaReview : name === "react" ? hooks : name === "./dashboard-session" ? { requestDashboardJson: async () => ({statuses: []}), ...api } : name === "./DancerPhotoPreview" ? { default: "img" } : name === "./DancerVideoThumbnail" ? thumbnail : name === "./DancerMediaPinButton" ? pinButton : name === "./DancerMediaViewer" ? viewer : name === "./dancer-profile-media-sync" ? { announceDancerProfileVideosChanged: announce } : requireTest(name) });
  return exports;
}
const exports = loadUploads();
const Uploads = exports.default;
const defaultProps = { photos: [], videos: [], isApproved: false, isPublic: false, isVideoLoading: false, videoError: "", onOpen() {}, onPhotoDeleted() {}, onVideoDeleted() {} };
const render = (props = {}) => renderToStaticMarkup(React.createElement(Uploads, { ...defaultProps, ...props })).replace(/<style>[\s\S]*?<\/style>/g, "");

test('photo and video editors automatically populate only media approved for the current club',()=>{
  for(const kind of ['photo','video']){
    const items=[{id:'a',status:'approved',imageUrl:'/a.jpg'},{id:'b',status:'approved',imageUrl:'/b.jpg'},
      {id:'draft',status:'pending',imageUrl:'/draft.jpg'}];
    const statuses=[['a','a'],['b','b']].map(([id,venueId])=>({id,kind,venueId,venueName:'Club '+venueId,status:'approved'}));
    const props={compact:true,expanded:true,slotEditor:true,mediaType:kind+'s',[kind+'s']:items};
    for(const id of ['a','b','a']){
      const state={statuses,error:'',selectedClub:{id,name:'Club '+id},filterToClub:true};
      const html=render({...props,clubMedia:state});
      assert.match(html,new RegExp('src="/'+id+'.jpg"'));
      assert.doesNotMatch(html,new RegExp('src="/'+(id==='a'?'b':'a')+'.jpg"'));
      assert.doesNotMatch(html,/src="\/draft.jpg"/);
      const all=render({...props,clubMedia:{...state,filterToClub:false}});
      for(const file of ['a','b','draft'])assert.match(all,new RegExp('src="/'+file+'.jpg"'));
      for(const extra of [{loading:true},{error:'Offline'},{statuses:[]}]){
        assert.doesNotMatch(render({...props,clubMedia:{...state,...extra}}),/src="\/(a|b|draft).jpg"/);
      }
    }
    assert.equal(items.length,3);
    const full=Array.from({length:50},(_,i)=>({id:String(i),status:'approved',imageUrl:'/full.jpg'}));
    const html=render({...props,[kind+'s']:full,clubMedia:{statuses:[],error:'',selectedClub:{id:'b',name:'Club B'},filterToClub:true}});
    assert.doesNotMatch(html,/dancer-media-slot-add|dancer-media-empty-slot/,'hidden media still consumes shared capacity');
  }
});

test('club rejection is visible on photo and video tiles, with exact club scope',()=>{
  for(const kind of ['photo','video']){
    const html=render({compact:true,expanded:true,slotEditor:true,mediaType:kind+'s',
      [kind+'s']:[{id:'media',status:'pending',imageUrl:'/private.jpg'}],
      clubMedia:{error:'',statuses:[
        {id:'media',kind,venueId:'a',venueName:'Spearmint Rhino',status:'rejected'},
        {id:'media',kind,venueId:'b',venueName:'Other club',status:'approved'},
      ]}});
    assert.match(html,/Not approved/);
    assert.match(html,/data-rejected="true"/);
    assert.match(html,/<li[^>]*data-needs-attention="true"/);
    assert.match(html,/Spearmint Rhino: Not approved here/);
    assert.doesNotMatch(html,/class="dancer-media-approval-indicator"/);
    assert.match(html,/Other club: Approved here/);
  }
});

test("signup keeps Add more outside the row from the start and stops at capacity", () => {
  for (const [mediaType, setupMinimum] of [["photos", 3], ["videos", 1]]) {
    const props = { compact: true, expanded: true, slotEditor: true, mediaType, setupMinimum };
    for (const count of [0, 1, 2, 3, 4, 6, 20, 49, 50]) {
      const items = Array.from({ length: count }, (_, i) => ({ id: String(i), status: "approved", imageUrl: "/preview.jpg" }));
      const html = render({ ...props, setupMinimumMet: count >= setupMinimum, [mediaType]: items });
      const extra = count < 50;
      const ready = count >= setupMinimum;
      assert.equal((html.match(/class="dancer-media-empty-slot"/g) || []).length, Math.max(0, setupMinimum - count));
      assert.equal((html.match(/class="dancer-media-slot-remove"/g) || []).length, count);
      assert.match(html, /data-setup-strip="true"/);
      assert.equal(html.includes(`aria-label="View all ${mediaType}"`), count > 3);
      assert.equal(html.includes('aria-label="Add main photo"'), mediaType === 'photos' && !count);
      assert.equal(html.includes('<b>Main photo</b>'), mediaType === 'photos' && !count);
      assert.equal(html.includes('<b>Video</b>'), mediaType === 'videos' && !count);
      assert.equal((html.match(/data-optional="true"/g) || []).length, Number(extra && ready));
      assert.equal(html.includes(`aria-label="Add more ${mediaType} (optional)"`), extra && ready);
      assert.equal(html.includes(`Add more ${mediaType}</button>`), extra);
      if (extra) assert.ok(html.indexOf(`aria-label="Add more ${mediaType}`) > html.indexOf("</ul>"));
      assert.doesNotMatch(html, /dancer-media-more-slots|Add 9 more/);
    }
  }
});

test("required and extra signup tiles open the picker and respect busy states", () => {
  for (const [mediaType, setupMinimum] of [["photos", 3], ["videos", 1]]) {
    let adds = 0;
    const controls = props => buttons(Uploads({ ...defaultProps, compact: true, expanded: true, slotEditor: true,
      mediaType, setupMinimum, onAdd: () => { adds++; }, ...props })).filter(button => button.props.className === "dancer-media-slot-add");
    const items = Array.from({ length: setupMinimum }, (_, i) => ({ id: String(i), status: "approved" }));
    for (const props of [{ setupMinimumMet: false }, { [mediaType]: items, setupMinimumMet: true }]) {
      const tiles = controls(props);
      assert.equal(tiles.at(-1).props["aria-label"], `Add more ${mediaType}${props.setupMinimumMet ? " (optional)" : ""}`);
      for (const button of tiles) {
        assert.equal(button.props["aria-haspopup"], "dialog");
        assert.ok(!button.props.disabled);
        button.props.onClick();
      }
      assert.ok(controls({ ...props, disabled: true }).every(button => button.props.disabled));
      if (mediaType === "videos") assert.ok(controls({ ...props, isVideoLoading: true }).every(button => button.props.disabled));
    }
    assert.equal(adds, setupMinimum + 2);
    const missing = controls({ [mediaType]: items, setupMinimumMet: false });
    assert.equal(missing.length, 1);
    assert.equal(missing[0].props["aria-label"], `Add more ${mediaType}`);
    const missingRequired = render({ compact:true, expanded:true, slotEditor:true, mediaType, setupMinimum, setupMinimumMet:false,
      [mediaType]:Array.from({length:6}, (_, i) => ({id:String(i),status:'rejected'})) });
    assert.match(missingRequired, /data-setup-strip/);
    assert.match(missingRequired, /dancer-setup-view-all/);
    const lastSlot = controls({ [mediaType]: Array(49).fill(null).map((_, i) => ({ id: String(i), status: "rejected" })), setupMinimumMet: false });
    assert.equal(lastSlot.length, 1);
    assert.equal(lastSlot[0].props["data-optional"], undefined);
  }
});

test("slot editors show three rows initially and keep every saved item beyond nine", () => {
  for (const count of [0, 4, 9, 10, 49, 50]) {
    for (const mediaType of ["photos", "videos"]) {
      const items = Array.from({ length: count }, (_, i) => ({ id: String(i), status: i % 2 ? "submitted" : "approved", imageUrl: "/preview.jpg" }));
      const html = render({ compact: true, expanded: true, slotEditor: true, mediaType, [mediaType]: items });
      assert.doesNotMatch(html, /data-setup-strip|dancer-setup-media-actions/);
      const empty = Math.min(50, Math.max(9, Math.ceil(count / 9) * 9)) - count;
      assert.equal((html.match(/class="dancer-media-empty-slot"/g) || []).length, empty);
      assert.equal((html.match(/class="dancer-media-slot-remove"/g) || []).length, count);
      assert.equal((html.match(/<li\b/g) || []).length, count + empty);
    }
  }
});

test("the plus slot opens its own uploader and removal is separate from preview", () => {
  let adds = 0;
  const tree = Uploads({ ...defaultProps, compact: true, expanded: true, slotEditor: true, mediaType: "photos",
    photos: [{ id: "pending", status: "pending" }], onAdd: () => { adds++; } });
  const controls = buttons(tree);
  controls.find(button => button.props.className === "dancer-media-slot-add").props.onClick();
  assert.equal(adds, 1);
  assert.equal(controls.find(button => button.props.className === "dancer-media-slot-remove").props["aria-label"], "Remove photo 1");
  assert.ok(controls.every(button => buttons(button).length === 1));
});

test("slot editors put pending approval on the image and keep captions clear without hiding failures", () => {
  const walk = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(walk)] : [];
  for (const mediaType of ["photos", "videos"]) {
    const tree = Uploads({ ...defaultProps, compact: true, expanded: true, slotEditor: true, mediaType,
      [mediaType]: [
        { id: "main", status: "pending", isPrimary: true, imageUrl: "/main.jpg" },
        { id: "approved", status: "approved", imageUrl: "/approved.jpg" },
        { id: "rejected", status: "rejected", imageUrl: "/rejected.jpg" },
      ] });
    const nodes=walk(tree), cards=nodes.filter(n=>n.type==='li'&&n.props['data-review-status']);
    assert.equal(cards[0].props['data-needs-attention'],undefined);
    assert.equal(cards[1].props['data-needs-attention'],undefined);
    assert.equal(cards[2].props['data-needs-attention'],true);
    for(const card of cards.slice(0,2)) assert.equal(React.Children.toArray(card.props.children).filter(n=>n.type==='strong'||n.type==='small').length,0);
    const indicator=walk(cards[0]).find(n=>n.props.className==='dancer-media-status-badge');
    assert.equal(indicator.type,'details');assert.equal(indicator.props['data-status'],'pending');
    assert.equal(walk(indicator).find(n=>n.type==='summary').props['aria-label'],'Pending approval');
    assert.equal(walk(cards[1]).find(n=>n.props.className==='dancer-media-status-badge').props['data-status'],'approved');
    assert.equal(nodes.filter(n=>n.props.className==='dancer-media-status-badge').length,3);
    assert.equal(nodes.filter(n=>n.props.className==='dancer-main-photo-badge').length,mediaType==='photos'?1:0);
    assert.equal(cards[2].props['data-rejected'],true);
    assert.equal(walk(cards[2]).find(n=>n.props.className==='dancer-media-status-badge').props['data-status'],'needs_changes');
    assert.match(renderToStaticMarkup(cards[2]),new RegExp(`Not approved — choose another ${mediaType==='photos'?'picture':'video'}`));
    const remove=walk(cards[0]).find(n=>n.props.className==='dancer-media-slot-remove');
    assert.equal(remove.props['data-close-control'],'');
    assert.equal(React.Children.only(remove.props.children).type,'svg');
  }
});

test('new and saved rejections use the same badge and finished-card layout for photos and videos', () => {
  const walk=node=>React.isValidElement(node)?[node,...React.Children.toArray(node.props.children).flatMap(walk)]:[];
  for (const kind of ['photo','video']) {
    let expectedBadge;
    for (const source of ['platform','club']) for (const uploading of [false,true]) for (const error of [undefined,'Not approved']) {
      let removes=0;
      const item={id:'rejected',status:source==='club'?'pending':'rejected',isPrimary:kind==='photo',imageUrl:'/rejected.jpg',
        ...(uploading?{upload:{label:'Processing',progress:100,error,onRemove(){removes++;}}}:{})};
      const tree=Uploads({...defaultProps,compact:true,expanded:true,slotEditor:true,mediaType:kind+'s',[kind+'s']:[item],
        clubMedia:{error:'',statuses:source==='club'?[{id:item.id,kind,venueId:'club',venueName:'Club',status:'rejected'}]:[]}});
      const nodes=walk(tree),card=nodes.find(n=>n.type==='li'&&n.props['data-rejected']);
      assert.ok(card);
      const badge=walk(card).filter(n=>n.props.className==='dancer-media-status-badge');
      assert.equal(badge.length,1);
      assert.equal(badge[0].props['data-status'],'needs_changes');
      const markup=renderToStaticMarkup(walk(badge[0]).find(n=>n.props.className==='dancer-media-status-face'));
      expectedBadge ||= markup;
      assert.equal(markup,expectedBadge);
      assert.equal(walk(card).some(n=>n.props.className==='dancer-media-slot-progress'||n.props.role==='progressbar'),false);
      assert.equal(walk(card).some(n=>String(n.props.className).includes('dancer-media-uploading-slot')),false);
      const remove=walk(card).find(n=>n.props.className==='dancer-media-slot-remove');
      assert.equal(remove.props['aria-label'],`Remove ${kind} 1`);
      if(uploading){remove.props.onClick();assert.equal(removes,1);assert.equal(walk(card).find(n=>n.props.className==='profile-upload-preview').props['aria-busy'],false);}
    }
  }
});

test('saved video preparation shows progress and failed processing offers Retry outside the options menu', () => {
 const props={compact:true,expanded:true,slotEditor:true,mediaType:'videos'};
 const processing=render({...props,videos:[{id:'processing',status:'moderating',moderationStatus:'moderating'}]});
 assert.match(processing,/Uploading…/);
 assert.match(processing,/role="progressbar" aria-label="Video 1: Uploading"/);
 assert.doesNotMatch(processing,/Pending approval|Ready to submit|dancer-media-processing-retry/);
 const failed=render({...props,videos:[{id:'failed',status:'submitted',moderationStatus:'moderation_error'}]});
 assert.match(failed,/<div class="dancer-media-processing-retry"><span class="dancer-media-review-retry">/);
 assert.match(failed,/aria-label="Retry video review"/);
 assert.equal((failed.match(/aria-label="Retry video review"/g)||[]).length,1);
 const pending=render({...props,videos:[{id:'pending',status:'submitted',moderationStatus:'submitted'}]});
 assert.doesNotMatch(pending,/Uploading…|role="progressbar"|dancer-media-processing-retry/);
});

test('only confirmed preparation replaces Uploading with Ready to submit', () => {
  for (const kind of ['photo', 'video']) {
    const props = { compact: true, expanded: true, slotEditor: true, mediaType: `${kind}s`,
      clubMedia: { statuses: [], submissionDrafts: [{ id: 'item', kind }] } };
    const renderItem = item => render({ ...props, [`${kind}s`]: [{ id: 'item', ...item }] });
    for (const progress of [0, 50, 100]) {
      const transferring = renderItem({ status: 'uploading', upload: { label: progress === 100 ? 'Processing' : 'Uploading', progress, onRemove() {} } });
      assert.match(transferring, /Uploading…/);
      assert.match(transferring, /dancer-upload-progress is-indeterminate/);
      assert.doesNotMatch(transferring, /Ready to submit|Processing|aria-valuenow|\d%/);
    }
    const processing = renderItem({ status: kind === 'photo' ? 'pending' : 'moderating', moderationStatus: 'moderating' });
    assert.match(processing, /Uploading…/);
    assert.doesNotMatch(processing, /Ready to submit|Processing|aria-valuenow|\d%/);
    const ready = renderItem({ status: kind === 'photo' ? 'pending' : 'submitted', moderationStatus: kind === 'photo' ? 'pending_review' : 'submitted' });
    assert.match(ready, /Ready to submit/);
    assert.doesNotMatch(ready, /role="progressbar"|Uploading…/);
    const failed = renderItem({ status: 'moderating', moderationStatus: 'moderation_error' });
    assert.doesNotMatch(failed, /role="progressbar"|Ready to submit/);
  }
});

test('photo and video transfers keep progress and cancellation inside the same grid card without Retry', () => {
  const walk=node=>React.isValidElement(node)?[node,...React.Children.toArray(node.props.children).flatMap(walk)]:[];
  for(const kind of ['photos','videos'])for(const error of [undefined,'Upload interrupted. Check your connection, then tap Retry.']){
    let cancels=0;
    const tree=Uploads({...defaultProps,compact:true,expanded:true,slotEditor:true,mediaType:kind,
      [kind]:[{id:'upload',previewKey:'selection',status:'uploading',imageUrl:'/local.jpg',upload:{label:error?'Upload failed':'Uploading',progress:45,error,onRemove(){cancels++;}}}]});
    const nodes=walk(tree),card=nodes.find(n=>n.type==='li'&&n.props['data-review-status']);
    assert.equal(card.props['data-needs-attention'],error ? true : undefined);
    assert.match(card.key,/selection$/);assert.equal(nodes.filter(n=>n.type==='li').length,9);
    const progressHtml=renderToStaticMarkup(card).replace(/<style>[\s\S]*?<\/style>/g,'');
    if(error)assert.doesNotMatch(progressHtml,/role="progressbar"/);
    else { assert.match(progressHtml,/role="progressbar"/); assert.doesNotMatch(progressHtml,/aria-valuenow|\d%/); }
    walk(card).find(n=>n.props.className==='dancer-media-slot-remove').props.onClick();assert.equal(cancels,1);
    const html=renderToStaticMarkup(tree).replace(/<style>[\s\S]*?<\/style>/g,'');
    assert.doesNotMatch(html,/>Retry<|dancer-media-review-retry|dancer-pending-media-box/);
    if(error)assert.match(html,/Upload interrupted. Check your connection, then tap Retry./);
  }
  const pending=render({compact:true,expanded:true,slotEditor:true,mediaType:'photos',photos:[{id:'pending',status:'pending',moderationStatus:'moderating',imageUrl:'/local.jpg'}]});
  assert.doesNotMatch(pending,/dancer-media-review-retry/);
});

function buttons(node) {
  if (!React.isValidElement(node)) return [];
  return [node.type === "button" ? node : null, ...React.Children.toArray(node.props.children).flatMap(buttons)].filter(Boolean);
}

test("failed photo and video tiles have their own Remove menu alongside Retry", () => {
  const walk = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(walk)] : [];
  for (const kind of ["photo", "video"]) {
    const calls = [];
    const items = [1, 2].map(id => ({ id: String(id), status: "uploading", previewKey: `local-${id}`,
      upload: { label: "Upload failed", error: "Offline", onRetry: () => calls.push(`retry ${id}`), onRemove: () => calls.push(`remove ${id}`) } }));
    const draw = () => walk(Uploads({ ...defaultProps, compact: true, expanded: true, slotEditor: true, mediaType: kind + "s", [kind + "s"]: items }));
    const secondCard = () => draw().filter(node => node.type === "li")[1];
    const menu = () => walk(secondCard()).find(node => node.type === "details" && node.props.name === "dancer-media-options");
    assert.equal(walk(menu()).find(node => node.type === "summary").props["aria-label"], `Options for ${kind} 2`);
    const remove = () => buttons(menu())[0];
    assert.equal(remove().props.children, "Remove");
    remove().props.onClick();
    assert.deepEqual(calls, ["remove 2"]);
    const retry = () => buttons(secondCard()).find(node => node.props.children === "Retry upload");
    retry().props.onClick();
    assert.deepEqual(calls, ["remove 2", "retry 2"]);
    items[1].upload.removing = true;
    assert.equal(remove().props.disabled, true);
    assert.equal(retry().props.disabled, true);
  }
});

test("an empty profile offers exactly one photo control and one video control without placeholder tiles", () => {
  const html = render();
  assert.equal((html.match(/<button /g) || []).length, 2);
  assert.match(html, /Add photo/);
  assert.match(html, /Add video/);
  assert.equal((html.match(/Camera or phone files/g) || []).length, 2);
  assert.doesNotMatch(html, /<li|<img|<video/);
  assert.match(html, /after club approval and completion of your profile setup/);
});

test("compact approved libraries collapse with counts while keeping their content mounted", () => {
  const html = render({ compact: true, photos: [{ id: "p", imageUrl: "/p.jpg", status: "approved" }], videos: [{ id: "v", videoUrl: "/v.mp4", status: "approved" }] });
  assert.equal((html.match(/<details class="profile-upload-group">/g) || []).length, 2);
  assert.equal((html.match(/<summary><strong>(Photos|Videos)<\/strong><span>1 added<\/span><\/summary>/g) || []).length, 2);
  assert.match(html, /src="\/p.jpg"/);
  assert.doesNotMatch(html, /<details class="profile-upload-group" open/);
});

test("guided onboarding shows approved libraries immediately without nested expand controls", () => {
  const html = render({ compact: true, expanded: true, photos: [{ id: "p", imageUrl: "/p.jpg", status: "approved" }], videos: [{ id: "v", videoUrl: "/v.mp4", status: "approved" }] });
  assert.equal((html.match(/<div class="profile-upload-group">/g) || []).length, 2);
  assert.match(html, /<header><strong>Photos<\/strong><span>1 added<\/span><\/header>/);
  assert.match(html, /src="\/p.jpg"/);
  assert.doesNotMatch(html, /<details class="profile-upload-group"/);
});

test("photo taps preview the selected image in the signup row, View all grid and My Media", () => {
  const items = ["approved", "pending", "approved", "approved"].map((status, index) =>
    ({ id: String(index), imageUrl: `/photo-${index}.jpg`, status }));
  for (const signup of [true, false]) {
    const ui = deletionHarness({ items, props: { compact: true, expanded: true, slotEditor: true, mediaType: "photos",
      setupMinimum: signup ? 3 : undefined } });
    for (const number of [2, 4]) {
      if (signup && number === 4) {
        ui.controls.find(button => button.props.className === "dancer-setup-view-all").props.onClick();
        ui.rerender();
      }
      const tile = ui.controls.find(button => button.props["aria-label"]?.startsWith(`View photo ${number}:`));
      assert.equal(tile.props["aria-haspopup"], "dialog");
      assert.equal(ui.html.includes(`aria-label="Options for photo ${number}"`), !signup);
      tile.props.onClick();
      ui.rerender();
      assert.equal(ui.preview.props.kind, "photo");
      assert.equal(ui.preview.props.imageUrl, items[number - 1].imageUrl);
      ui.preview.props.onClose();
      ui.rerender();
      assert.equal(ui.preview, undefined);
      assert.equal(ui.html.includes("data-setup-strip"), signup && number === 2);
    }
    assert.equal(ui.requests.length, 0);
    ui.unmount();
  }
});

test("signup keeps edits in the preview and hides pinning while the regular editor keeps its menu", () => {
  for (const section of ["photos", "videos"]) {
    const isPhoto = section === "photos";
    const kind = isPhoto ? "photo" : "video";
    let replaced = 0;
    const items = ["draft", "approved", "submitted"].map(id => ({
      id, isPinned: id === "approved", status: id === "approved" ? "approved" : isPhoto ? "pending" : "submitted",
      imageUrl: "/image.jpg", videoUrl: "/clip.mp4", onReplaceVideo: () => { replaced++; },
    }));
    const props = { compact: true, expanded: true, slotEditor: true, mediaType: section, onMediaPinned() {},
      clubMedia: { statuses: [], submissionDrafts: [{ id: "draft", kind }] },
      photoActions: id => React.createElement("button", { type: "button" }, "Replace " + id) };
    const dashboard = render({ ...props, [section]: items });
    assert.match(dashboard, /dancer-thumbnail-menu/);
    assert.match(dashboard, />Pin</);
    const ui = deletionHarness({ section, items, props: { ...props, setupMinimum: isPhoto ? 3 : 1 } });
    assert.doesNotMatch(ui.html, /dancer-thumbnail-menu|dancer-photo-pin-indicator|>Pin<|>Unpin<|>Replace /);
    for (const [index, item] of items.entries()) {
      const prefix = (isPhoto ? "View photo " : "Play video ") + (index + 1) + ":";
      ui.controls.find(b => b.props["aria-label"]?.startsWith(prefix)).props.onClick();
      ui.rerender();
      const actions = buttons(ui.preview.props.actions);
      if (item.id === "submitted") assert.equal(actions.length, 0);
      else if (isPhoto) assert.equal(actions[0].props.children, "Replace " + item.id);
      else {
        assert.equal(actions[0].props.children, "Replace video");
        actions[0].props.onClick();
        ui.rerender();
        assert.equal(ui.preview, undefined);
      }
      ui.preview?.props.onClose();
      ui.rerender();
    }
    assert.equal(replaced, isPhoto ? 0 : 2);
    assert.equal(ui.requests.length, 0);
    ui.unmount();
  }
});

test("signup failures have direct retries and confirm removal without a menu", async () => {
  for (const kind of ["photo", "video"]) {
    let confirmed = false, retries = 0, removals = 0;
    const section = kind + "s";
    const items = [
      { id: "local", status: "uploading", upload: { label: "Upload failed", error: "Offline",
        onRetry: () => { retries++; }, onRemove: () => { removals++; } } },
      { id: "saved", status: kind === "photo" ? "pending" : "submitted", moderationStatus: "moderation_error" },
    ];
    const ui = deletionHarness({ section, items, confirm: () => confirmed, props: {
      compact: true, expanded: true, slotEditor: true, mediaType: section, setupMinimum: kind === "photo" ? 3 : 1 } });
    assert.doesNotMatch(ui.html, /dancer-thumbnail-menu/);
    assert.ok(ui.html.includes(`aria-label="Retry ${kind} review"`));
    ui.controls.find(b => b.props["aria-label"]?.endsWith("1: Upload failed")).props.onClick();
    ui.rerender();
    assert.equal(ui.preview.props.actions.props.children, "Offline");
    ui.preview.props.onClose();
    ui.rerender();
    ui.controls.find(b => b.props.children === "Retry upload").props.onClick();
    assert.equal(retries, 1);
    const remove = ui.controls.find(b => b.props["aria-label"] === `Remove ${kind} 1`);
    await remove.props.onClick();
    assert.equal(removals, 0);
    confirmed = true;
    await remove.props.onClick();
    assert.equal(removals, 1);
    ui.unmount();
  }
});

test("separate upload sections render only their own media and loading feedback", () => {
  const media = { photos: [{ id: "photo", imageUrl: "/photo.jpg", status: "approved" }], videos: [{ id: "video", videoUrl: "/video.mp4", status: "approved" }], compact: true };
  const photos = render({ ...media, mediaType: "photos", isVideoLoading: true, videoError: "Video error" });
  assert.match(photos, /aria-label="Uploaded photos"/);
  assert.match(photos, /Photo 1/);
  assert.doesNotMatch(photos, /Video 1|Video error|Loading/);
  const videos = render({ ...media, mediaType: "videos" });
  assert.match(videos, /aria-label="Uploaded videos"/);
  assert.match(videos, /Video 1/);
  assert.doesNotMatch(videos, /Photo 1|photo\.jpg/);
  assert.match(render({ mediaType: "videos", compact: true, isVideoLoading: true }), /Loading/);
});

test("Add buttons open upload controls while thumbnails preview only the selected media", () => {
  const opened = [];
  const states = [];
  let cursor = 0;
  const Module = loadUploads({ hooks: { ...staticHooks, useState(initial) { const i = cursor++; if (!(i in states)) states[i] = typeof initial === "function" ? initial() : initial; return [states[i], value => { states[i] = value; }]; } } }).default;
  const props = { ...defaultProps, photos: [{ id: "p", imageUrl: "/p.jpg", status: "approved" }], videos: [{ id: "v", videoUrl: "/v.mp4", status: "submitted" }], onOpen: (section) => opened.push(section) };
  const draw = () => { cursor = 0; return Module(props); };
  const controls = buttons(draw()).filter(button => button.props.className !== "profile-upload-delete");
  assert.equal(controls.length, 4);
  controls[0].props.onClick(); controls[2].props.onClick();
  assert.deepEqual(opened, ["photos", "videos"]);
  for (const [buttonIndex, media] of [[1, "photo"], [3, "video"]]) {
    controls[buttonIndex].props.onClick();
    const preview = React.Children.toArray(draw().props.children).find(child => child?.type === viewer.default);
    assert.equal(preview.props.kind, media);
    assert.equal(preview.props.label, media === "photo" ? "Photo 1" : "Video 1");
    assert.equal(preview.props[media === "photo" ? "imageUrl" : "videoUrl"], media === "photo" ? "/p.jpg" : "/v.mp4");
    preview.props.onClose();
    assert.ok(!React.Children.toArray(draw().props.children).some(child => child?.type === viewer.default));
  }
  assert.deepEqual(opened, ["photos", "videos"], "viewing media must never reopen an upload box");
});

test("uploaded previews retain pending and rejected items without presenting them as posted", () => {
  const html = render({
    photos: [{ id: "approved", imageUrl: "/approved.jpg", status: "approved" }, { id: "pending", status: "pending" }, { id: "rejected", status: "rejected" }],
    videos: [{ id: "checking", status: "moderating" }],
  });
  assert.equal((html.match(/<li\b/g) || []).length, 4);
  assert.match(html, /3 added/);
  assert.match(html, /1 added/);
  assert.match(html, /Approved/);
  assert.match(html, /Awaiting final approval/);
  assert.match(html, /Not approved/);
  assert.doesNotMatch(html, /Added to your profile/);
});

test("upload progress, failure, and unknown statuses never imply publication", () => {
  assert.equal(exports.profileUploadStatus("uploading"), "Upload incomplete");
  assert.equal(exports.profileUploadStatus("failed"), "Upload failed");
  assert.equal(exports.profileUploadStatus("unknown"), "Check upload status");
  assert.equal(exports.profileUploadStatus("submitted"), "Awaiting final approval");
});

test("an approved dancer sees the actual review state of each photo", () => {
  const html = render({ isApproved: true, isPublic: true, photos: [
    { id: "approved", status: "approved", moderationStatus: "pending_review" },
    { id: "waiting", status: "pending", moderationStatus: "pending_review" },
    { id: "active", status: "pending", moderationStatus: "moderating" },
    { id: "delayed", status: "pending", moderationStatus: "moderation_error" },
  ] });
  assert.match(html, /View photo 1: Approved/);
  assert.match(html, /View photo 2: Awaiting final approval/);
  assert.match(html, /View photo 3: Awaiting final approval/);
  assert.match(html, /View photo 4: Review delayed/);
});

test("every photo and video has three-dot options with an approval-aware pin action inside", () => {
  const items = ["approved", "pending", "rejected"].map((status, index) => ({ id: String(index), status, isPinned: index === 0 }));
  const html = render({ photos: items, videos: items, onMediaPinned() {} });
  const pins = html.match(/<button[^>]*aria-label="(?:Unpin|Pin) [^>]*>/g);
  assert.equal(pins.length, 6);
  assert.equal((html.match(/<summary class="dashboard-menu-trigger" aria-label="Options for/g) || []).length, 6);
  assert.equal((html.match(/<details class="dancer-media-menu/g) || []).length, 6);
  for (const [index, pin] of pins.entries()) {
    const approved = index % 3 === 0;
    assert.match(pin, new RegExp(`aria-label="${approved ? "Unpin" : "Pin"} ${index < 3 ? "photo" : "video"} ${index % 3 + 1}"`));
    if (approved) assert.doesNotMatch(pin, /disabled/);
    else assert.match(pin, /disabled=""/);
  }
  assert.doesNotMatch(html, /<details[^>]* open=""|class="dancer-media-pin /);
});

test("saved media visibility copy respects profile approval and incognito", () => {
  const visible = render({ isApproved: true, isPublic: true });
  assert.match(visible, /<span aria-hidden="false">Approved uploads appear on your profile\.<\/span>/);
  assert.match(visible, /<span aria-hidden="true">Uploads stay saved\. Hidden while incognito\.<\/span>/);
  const hidden = render({ isApproved: true, isPublic: false });
  assert.match(hidden, /<span aria-hidden="false">Uploads stay saved\. Hidden while incognito\.<\/span>/);
  assert.match(hidden, /<span aria-hidden="true">Approved uploads appear on your profile\.<\/span>/);
});

test("saved gallery photos keep numbered labels and identify the main photo once", () => {
  const html = render({ photos: [{ id: "main", status: "approved", isPrimary: true }, { id: "other", status: "approved" }] });
  assert.match(html, /View photo 1: Approved/);
  assert.match(html, /<strong>Photo 1<\/strong>/);
  assert.match(html, /<strong>Photo 2<\/strong>/);
  assert.doesNotMatch(render({ photos: [{ id: "first", status: "approved" }] }), /Main photo/);
  assert.equal((html.match(/>Main photo</g) || []).length, 1);
});

test("each photo and video preview has a separate accessible Delete button", () => {
  const tree = Uploads({ ...defaultProps, photos: [{ id: "p", status: "approved" }, { id: "pending", status: "pending" }], videos: [{ id: "v", status: "approved" }] });
  const deletes = buttons(tree).filter(button => button.props.className === "profile-upload-delete");
  assert.deepEqual(deletes.map(button => button.props["aria-label"]), ["Delete photo 1", "Delete photo 2", "Delete video 1"]);
  for (const button of buttons(tree)) assert.equal(buttons(button).length, 1, "delete and preview buttons must never be nested");
});

function deletionHarness({ section = "photos", items, statuses = [], props = {}, confirm = () => true, remove = async () => ({ ok: true }) } = {}) {
  const slots = [], effects = [], requests = [], changes = [], busy = [], announcements = [];
  let cursor = 0, dirty = true, tree;
  const hooks = { ...React,
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], value => { slots[index] = typeof value === "function" ? value(slots[index]) : value; dirty = true; }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ||= { current: initial }; },
    useEffect(effect) { const index = cursor++; if (!(index in slots)) { slots[index] = true; effects.push(effect); } },
  };
  const Module = loadUploads({ hooks, confirm, announce: () => announcements.push(true), api: {
    requestDashboardJson: async () => ({statuses}),
    requestDancerMediaPin: async (kind, id, isPinned) => { requests.push({kind, id, isPinned}); return {isPinned}; },
    requestDancerPhotosJson: options => { requests.push(options); return remove(options); },
    requestDancerProfileJson: options => { requests.push(options); throw new Error("Deletion must not wait for a profile refresh."); },
    requestDancerTvVideoJson: (videoId, options) => { requests.push({ ...options, videoId }); return remove(options); },
  } }).default;
  const cleanups = [];
  function renderState() {
    if (!dirty) return;
    dirty = false; cursor = 0;
    tree = Module({ ...defaultProps, ...props, [section]: items || [{ id: section === "photos" ? "photo-id" : "video-id", imageUrl: "/preview.jpg", status: "pending" }], onPhotoDeleted: (...args) => changes.push(args), onVideoDeleted: (...args) => changes.push(args), onDeleteBusyChange: value => busy.push(value) });
    effects.splice(0).forEach(effect => cleanups.push(effect()));
  }
  renderState();
  return {
    requests, changes, busy, announcements,
    get controls() { return buttons(tree); },
    get preview() { return React.Children.toArray(tree.props.children).find(child => child.type === viewer.default); },
    get deleteButton() { return buttons(tree).find(button => button.props.className === "profile-upload-delete"); },
    get html() { return renderToStaticMarkup(tree).replace(/<style>[\s\S]*?<\/style>/g, ""); },
    async settle() { await new Promise(resolve => setImmediate(resolve)); renderState(); },
    rerender() { dirty = true; renderState(); },
    unmount() { cleanups.forEach(cleanup => cleanup?.()); },
  };
}

test("signup retains the same four slots through upload, processing and checks for photos and videos", () => {
  for (const section of ["photos", "videos"]) {
    const items = Array.from({ length: 4 }, (_, i) => ({
      id: String(i), previewKey: "preview-" + i, status: "uploading",
      upload: { label: "Uploading", onRemove() {} },
    }));
    let ready = false;
    const ui = deletionHarness({ section, items, props: { compact:true, expanded:true, slotEditor:true, mediaType:section,
      setupMinimum:section === "photos" ? 3 : 1, get setupMinimumMet() { return ready; } } });
    function checkLayout(progressCount) {
      ui.rerender();
      assert.match(ui.html, /data-setup-strip="true"/);
      assert.equal((ui.html.match(/<li\b/g) || []).length, 4);
      assert.equal((ui.html.match(/role="progressbar"/g) || []).length, progressCount);
      assert.doesNotMatch(ui.html, /dancer-media-empty-slot/);
      assert.match(ui.html, /aria-expanded="false"/);
    }
    checkLayout(4);
    for (const item of items) Object.assign(item, { upload: undefined, status: "moderating" });
    ready = true;
    checkLayout(4);
    const toggle = () => ui.controls.find(button => button.props.className === "dancer-setup-view-all");
    toggle().props.onClick();
    ready = false;
    for (const item of items) item.status = "approved";
    ui.rerender();
    assert.doesNotMatch(ui.html, /data-setup-strip/);
    assert.equal(toggle().props["aria-expanded"], true);
    toggle().props.onClick();
    checkLayout(0);
    ui.unmount();
  }
});

for (const dashboardLibrary of [false, true]) test(`twenty uploads expand in place with all actions (dashboard=${dashboardLibrary})`, () => {
  for (const section of ["photos", "videos"]) {
    const items = Array.from({ length: 20 }, (_, i) => ({ id: String(i), status: "approved", imageUrl: "/preview.jpg" }));
    let adds = 0;
    const ui = deletionHarness({ section, items, props: { compact:true, expanded:true, slotEditor:true, mediaType:section,
      dashboardLibrary, setupMinimum: dashboardLibrary ? undefined : section === "photos" ? 3 : 1, setupMinimumMet:true, onAdd: () => { adds++; } } });
    const toggle = () => ui.controls.find(button => button.props.className === "dancer-setup-view-all");
    for (const expanded of [false, true, false]) {
      assert.equal(ui.html.includes("data-setup-strip"), !expanded);
      assert.equal(toggle().props["aria-expanded"], expanded);
      assert.equal(toggle().props["aria-controls"], "dancer-setup-" + section);
      assert.equal(ui.controls.filter(button => button.props.className === "dancer-media-slot-remove").length, 20);
      ui.controls.find(button => button.props.className === "dancer-media-slot-add").props.onClick();
      toggle().props.onClick();
      ui.rerender();
    }
    assert.equal(adds, 3);
    assert.equal(ui.requests.length, 0);
    ui.unmount();
  }
});

test("deleting below the signup photo minimum restores only the missing slot in the same row", async () => {
  const items = Array.from({ length: 4 }, (_, i) => ({ id: String(i), status: "approved", imageUrl: "/preview.jpg" }));
  const ui = deletionHarness({ items, props: { compact:true, expanded:true, slotEditor:true, mediaType:"photos",
    setupMinimum:3, setupMinimumMet:true } });
  assert.match(ui.html, /data-setup-strip/);
  for (const n of [4, 3]) {
    ui.controls.find(button => button.props["aria-label"] === `Remove photo ${n}`).props.onClick();
    await ui.settle();
    assert.match(ui.html, /data-setup-strip/);
    assert.doesNotMatch(ui.html, /dancer-setup-view-all/);
  }
  assert.deepEqual(ui.changes, [["3"], ["2"]]);
  assert.equal((ui.html.match(/class="dancer-media-empty-slot"/g) || []).length, 1);
  assert.match(ui.html, /aria-label="Add photo"/);
  assert.match(ui.html, /aria-label="Add more photos"/);
  ui.unmount();
});

test("signup brings an offscreen upload error into the row once and respects subsequent swipes", () => {
  const effects = [];
  const Module = loadUploads({ hooks: { ...staticHooks, useEffect: fn => effects.push(fn) } }).default;
  const photos = Array.from({ length: 20 }, (_, i) => ({ id: String(i), status: "approved", imageUrl: "/preview.jpg" }));
  photos[19] = { id: "last", status: "failed", upload: { label: "Upload failed", error: "Offline", onRetry() {}, onRemove() {} } };
  const tree = Module({ ...defaultProps, photos, mediaType:"photos", compact:true, expanded:true, slotEditor:true,
    setupMinimum:3, setupMinimumMet:true, clubMedia:{ statuses:[] } });
  const walk = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(walk)] : [];
  const list = walk(tree).find(node => node.props["data-setup-strip"]);
  const card = walk(list).filter(node => node.type === "li")[19];
  assert.equal(card.props["data-needs-attention"], true);
  assert.ok(buttons(card).some(button => button.props.children === "Retry upload"));
  assert.ok(buttons(card).some(button => button.props["aria-label"] === "Remove photo 20"));
  const failures = [];
  const strip = { scrollLeft: 0, getBoundingClientRect: () => ({ left: 16, right: 366 }), querySelectorAll(selector) {
    assert.equal(selector, 'li[data-needs-attention="true"]');
    return failures;
  } };
  const at = left => ({ getBoundingClientRect: () => ({ left: left - strip.scrollLeft, right: left + 100 - strip.scrollLeft }) });
  failures.push(at(2016));
  list.props.ref.current = strip;
  effects.forEach(fn => fn());
  assert.equal(strip.scrollLeft, 2000);
  strip.scrollLeft = 400;
  effects.forEach(fn => fn());
  assert.equal(strip.scrollLeft, 400);
  failures.unshift(at(1016));
  effects.forEach(fn => fn());
  assert.equal(strip.scrollLeft, 1000, "a second failure is revealed even while the first is unresolved");
  failures.shift();
  effects.forEach(fn => fn());
  assert.equal(strip.scrollLeft, 2000, "resolving one brings the remaining failure into view");
});

test("the signup video slot opens the picker, becomes a preview and returns after the last video is removed", async () => {
  let adds = 0;
  const items = [];
  const props = { compact: true, expanded: true, slotEditor: true, mediaType: "videos", setupMinimum: 1, onAdd: () => { adds++; },
    get setupMinimumMet() { return items.length > 0; } };
  const ui = deletionHarness({ section: "videos", items, props });
  const slot = () => ui.controls.find(button => button.props.className === "dancer-media-slot-add");
  assert.equal(slot().props["aria-label"], "Add video");
  assert.equal(slot().props["aria-haspopup"], "dialog");
  slot().props.onClick();
  assert.equal(adds, 1);
  items.push({ id: "clip", status: "submitted", imageUrl: "/poster.jpg" });
  ui.rerender();
  assert.equal(slot().props["aria-label"], "Add more videos (optional)");
  assert.match(ui.html, /aria-label="Play video 1/);
  slot().props.onClick();
  assert.equal(adds, 2);
  ui.controls.find(button => button.props["aria-label"] === "Remove video 1").props.onClick();
  await ui.settle();
  assert.deepEqual(ui.changes, [["clip"]]);
  assert.equal(slot().props["aria-label"], "Add video");
  assert.equal((ui.html.match(/class="dancer-media-empty-slot"/g) || []).length, 1);
  assert.match(ui.html, /aria-label="Add more videos"/);
  ui.unmount();
});

test("Add more expands either media grid nine slots at a time and stops at capacity", () => {
  for (const section of ['photos','videos']) {
    const ui=deletionHarness({section,items:[],props:{compact:true,expanded:true,slotEditor:true,mediaType:section}});
    const more=()=>ui.controls.find(b=>b.props.className==='dancer-media-more-slots');
    const count=()=> (ui.html.match(/<li\b/g)||[]).length;
    assert.equal(count(),9);
    for(const expected of [18,27,36,45,50]){
      const added=expected-count();
      assert.match(more().props['aria-label'],new RegExp(`Add ${added} more`));
      more().props.onClick();ui.rerender();assert.equal(count(),expected);
    }
    assert.equal(more(),undefined);
    assert.equal(ui.requests.length,0);
  }
});

test("filling a revealed page keeps its slot count until Add more is chosen again", () => {
  const items=[],ui=deletionHarness({items,props:{compact:true,expanded:true,slotEditor:true,mediaType:'photos'}});
  const more=()=>ui.controls.find(b=>b.props.className==='dancer-media-more-slots');
  more().props.onClick();ui.rerender();
  items.push(...Array.from({length:10},(_,i)=>({id:`p${i}`,status:'pending',imageUrl:'/photo.jpg'})));
  ui.rerender();assert.equal((ui.html.match(/<li\b/g)||[]).length,18);
  more().props.onClick();ui.rerender();assert.equal((ui.html.match(/<li\b/g)||[]).length,27);
});

test("photo deletion removes the preview immediately, blocks duplicates, and confirms without a profile refresh", async () => {
  let release, confirmations = 0;
  const ui = deletionHarness({ confirm: () => { confirmations++; return true; }, remove: () => new Promise(resolve => { release = resolve; }) });
  const button = ui.deleteButton;
  button.props.onClick(); button.props.onClick(); await ui.settle();
  assert.equal(confirmations, 1);
  assert.equal(ui.requests.length, 1);
  assert.deepEqual(ui.busy, [true]);
  assert.deepEqual(JSON.parse(ui.requests[0].body), { photoId: "photo-id" });
  assert.equal(ui.requests[0].method, "DELETE");
  assert.equal(ui.deleteButton, undefined);
  assert.match(ui.html, /0 added/);
  assert.match(ui.html, /Deleting photo…/);
  assert.doesNotMatch(ui.html, /Photo deleted\./);
  assert.equal(ui.changes.length, 0, "do not mutate the saved profile before confirmation");
  ui.rerender();
  assert.equal(ui.deleteButton, undefined, "stale parent photos must not restore a pending deletion");
  release({ ok: true }); await ui.settle();
  assert.equal(ui.deleteButton, undefined);
  assert.match(ui.html, /0 added/);
  assert.doesNotMatch(ui.html, /Deleting photo|Photo deleted|profile-upload-status/);
  assert.deepEqual(ui.changes, [["photo-id"]]);
  assert.equal(ui.requests.length, 1);
  assert.deepEqual(ui.busy, [true, false]);
});

test("the profile editor keeps closing and saving unavailable while a preview deletion is in flight", () => {
  const dashboard = readFileSync(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8");
  assert.match(dashboard, /if \(avatarUploadingRef.current \|\| photoDeletingRef.current\) return/);
  assert.match(dashboard, /if \(!onEditorSave \|\| isEditorSaving \|\| photoDeletingRef.current\) return/);
  assert.match(dashboard, /onDeleteBusyChange=\{reportPhotoDeleteBusy\}/);
  assert.match(dashboard, /disabled=\{isEditorSaving \|\| isPhotoDeleting \|\| !requirementsComplete\}/);
});

test("canceling preview deletion makes no request", async () => {
  const ui = deletionHarness({ confirm: () => false });
  ui.deleteButton.props.onClick(); await ui.settle();
  assert.equal(ui.requests.length, 0);
  assert.ok(ui.deleteButton);
});

test("failed preview deletion restores the picture and exposes a usable error", async () => {
  let reject;
  const ui = deletionHarness({ remove: () => new Promise((_, fail) => { reject = fail; }) });
  ui.deleteButton.props.onClick(); await ui.settle();
  assert.equal(ui.deleteButton, undefined);
  reject(new Error("Connection lost. Try again.")); await ui.settle();
  assert.equal(ui.changes.length, 0);
  assert.equal(ui.deleteButton.props.disabled, false);
  assert.match(ui.html, /1 added/);
  assert.match(ui.html, /Connection lost\. Try again\./);
  assert.deepEqual(ui.busy, [true, false]);
  assert.doesNotMatch(ui.html, /Photo deleted\./);
});

test("remaining thumbnails stay enabled while a photo deletion is pending", async () => {
  let release;
  const ui = deletionHarness({ items: [
    { id: "first", imageUrl: "/first.jpg", status: "approved" },
    { id: "second", imageUrl: "/second.jpg", status: "approved" },
  ], remove: () => new Promise(resolve => { release = resolve; }) });
  ui.deleteButton.props.onClick(); await ui.settle();
  assert.match(ui.html, /1 added/);
  assert.doesNotMatch(ui.html, /src="\/first.jpg"/);
  const preview = ui.controls.find(control => control.props["aria-label"] === "View photo 1: Approved");
  assert.equal(preview.props.disabled, false);
  assert.equal(ui.deleteButton.props.disabled, true, "conflicting mutations wait for confirmation");
  release({ ok: true }); await ui.settle();
  assert.equal(ui.deleteButton.props.disabled, false);
});

test("stale parent photos never restore a confirmed deleted preview", async () => {
  const ui = deletionHarness();
  ui.deleteButton.props.onClick(); await ui.settle();
  ui.rerender();
  assert.equal(ui.deleteButton, undefined);
  assert.equal(ui.changes.length, 1);
  assert.doesNotMatch(ui.html, /Deleting photo|Photo deleted|profile-upload-status/);
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.requests.filter(request => request.method === "DELETE").length, 1);
});

test("closing a preview aborts its request and ignores late results", async () => {
  let release;
  const ui = deletionHarness({ remove: () => new Promise(resolve => { release = resolve; }) });
  ui.deleteButton.props.onClick(); await ui.settle(); ui.unmount();
  release({ ok: true }); await ui.settle();
  assert.equal(ui.requests[0].signal.aborted, true);
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.changes.length, 0);
});

test("video preview deletion confirms once, blocks duplicate clicks, and refreshes the saved library", async () => {
  let release, confirmations = 0;
  const ui = deletionHarness({ section: "videos", confirm: () => { confirmations++; return true; }, remove: () => new Promise(resolve => { release = resolve; }) });
  const button = ui.deleteButton;
  button.props.onClick(); button.props.onClick(); await ui.settle();
  assert.equal(confirmations, 1);
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.requests[0].videoId, "video-id");
  assert.equal(ui.requests[0].method, "DELETE");
  assert.match(ui.html, /aria-label="Deleting video 1" aria-busy="true"/);
  assert.ok(ui.controls.every(control => control.props.disabled));
  release({ ok: true }); await ui.settle();
  assert.equal(ui.deleteButton, undefined);
  assert.deepEqual(ui.changes, [["video-id"]]);
  assert.deepEqual(ui.busy, [true, false]);
  assert.deepEqual(ui.announcements, [true]);
  assert.doesNotMatch(ui.html, /Video deleted|profile-upload-status/);
});

test("cancelled or failed video deletion keeps the preview without claiming success", async () => {
  const cancelled = deletionHarness({ section: "videos", confirm: () => false });
  cancelled.deleteButton.props.onClick(); await cancelled.settle();
  assert.equal(cancelled.requests.length, 0);
  const failed = deletionHarness({ section: "videos", remove: async () => { throw new Error("Connection lost. Try again."); } });
  failed.deleteButton.props.onClick(); await failed.settle();
  assert.ok(failed.deleteButton);
  assert.equal(failed.deleteButton.props.disabled, false);
  assert.equal(failed.changes.length, 0);
  assert.equal(failed.announcements.length, 0);
  assert.match(failed.html, /Connection lost\. Try again\./);
});

test("closing during video deletion aborts and ignores late responses", async () => {
  let release;
  const ui = deletionHarness({ section: "videos", remove: () => new Promise(resolve => { release = resolve; }) });
  ui.deleteButton.props.onClick(); await ui.settle(); ui.unmount();
  release({ ok: true }); await ui.settle();
  assert.equal(ui.requests[0].signal.aborted, true);
  assert.equal(ui.changes.length, 0);
  assert.equal(ui.announcements.length, 0);
});

test("loading and a failed video request are distinguishable from an empty video library", () => {
  const loading = render({ isVideoLoading: true });
  assert.match(loading, /Loading…/);
  assert.equal((loading.match(/0 added/g) || []).length, 1);
  const opened = [];
  let retries = 0;
  const props = { ...defaultProps, videoError: "Unable to load your videos.", onOpen: (section) => opened.push(section) };
  const html = render(props);
  assert.match(html, /Unavailable/);
  assert.match(html, /Unable to load your videos/);
  assert.equal((html.match(/0 added/g) || []).length, 1);
  const Module = loadUploads({ announce: () => { retries++; } }).default;
  buttons(Module(props)).at(-1).props.onClick();
  assert.equal(retries, 1);
  assert.deepEqual(opened, []);
});

test("large saved libraries remain accessible and thumbnails do not start video downloads", () => {
  const html = render({ videos: Array.from({ length: 50 }, (_, index) => ({ id: `v-${index}`, imageUrl: `/poster-${index}.jpg`, status: "approved" })) });
  assert.equal((html.match(/<li\b/g) || []).length, 50);
  assert.match(html, /Play video 50: Approved/);
  assert.match(html, /loading="lazy"/);
  assert.doesNotMatch(html, /<video/);
});

test("video upload confirmation only claims posting for approved media on an eligible visible profile", () => {
  const studio = readFileSync(new URL("../app/dashboard/DancerTvStudio.tsx", import.meta.url), "utf8");
  assert.match(studio, /video.status === "approved" \? \([\s\S]*?!workspace\??\.profileEligible[\s\S]*?after setup and approval[\s\S]*?workspace\??\.profileVisible[\s\S]*?Added to your profile[\s\S]*?Hidden while incognito is on/);
});

test('dancers see independent approvals and rejections labeled with their club', async()=>{
 const ui=deletionHarness({statuses:[
  {id:'upload',photoId:'photo-id',kind:'photo',venueId:'a',venueName:'Club A',status:'approved'},
  {id:'upload',photoId:'photo-id',kind:'photo',venueId:'b',venueName:'Club B',status:'rejected',reason:'Club dress code'},
  {id:'new-upload',kind:'photo',venueId:'b',venueName:'Club B',status:'pending'},
 ]});await ui.settle();
 assert.match(ui.html,/Club A: Approved here/);assert.match(ui.html,/Club B: Not approved here/);assert.match(ui.html,/Not approved/);
 ui.unmount();
});

test('a club rejection hides the photo only in the rejecting club’s grid',()=>{
 const statuses=[
  {id:'saved',kind:'photo',venueId:'a',venueName:'Club A',status:'approved'},
  {id:'saved',kind:'photo',venueId:'b',venueName:'Club B',status:'rejected',reason:'Choose a different outfit'},
 ];
 const props={compact:true,expanded:true,slotEditor:true,mediaType:'photos',photos:[{id:'saved',status:'approved',imageUrl:'/saved.jpg'}]};
 const atA=render({...props,clubMedia:{statuses,error:'',selectedClub:{id:'a',name:'Club A'}}});
 assert.match(atA,/data-status="approved"/);assert.match(atA,/aria-label="Approved · Club A"/);assert.doesNotMatch(atA,/data-rejected="true"|Not approved at Club B/);assert.match(atA,/saved.jpg/);
 const atB=render({...props,clubMedia:{statuses,error:'',selectedClub:{id:'b',name:'Club B'}}});
 assert.doesNotMatch(atB,/saved\.jpg/);
 assert.match(atB,/aria-label="Add photo"/);
 const all=render({...props,clubMedia:{statuses,error:'',selectedClub:null}});
 assert.match(all,/saved\.jpg/);
 assert.doesNotMatch(all,/data-rejected="true"/);
});


test('photo and video badges distinguish drafts, pending review and unavailable club status',()=>{
 for(const kind of ['photo','video']){
  const props={compact:true,expanded:true,slotEditor:true,mediaType:kind+'s',[kind+'s']:[{id:'one',status:'approved',imageUrl:'/saved.jpg'}]};
  const selectedClub={id:'a',name:'Club A'};
  for(const [submissionState,label] of [['draft','Ready to submit'],['pending','Pending approval'],['approved','Approved'],['needs_changes','Needs changes']]){
   const html=render({...props,clubMedia:{selectedClub,error:'',statuses:[{id:'one',kind,venueId:'a',status:'approved',submissionState}]}});
   assert.match(html,new RegExp(`data-status="${submissionState}"`));
   assert.match(html,new RegExp(`<summary aria-label="${label} · Club A"`));
   assert.doesNotMatch(html,/dancer-media-status-overlay|dancer-media-approval-indicator/);
  }
  for(const unavailable of [{loading:true,error:''},{error:'Club status unavailable'}]){
   const html=render({...props,clubMedia:{selectedClub,statuses:[{id:'one',kind,venueId:'a',status:'approved',submissionState:'approved'}],...unavailable}});
   assert.match(html,/data-status="unknown"/);assert.doesNotMatch(html,/data-status="approved"/);
  }
 }
});

test('signup badges visibly distinguish drafts from submitted photos and videos', () => {
  for (const kind of ['photo', 'video']) {
    const props = { compact:true, expanded:true, slotEditor:true, mediaType:kind+'s', setupMinimum:kind==='photo'?3:1,
      [kind+'s']:[{id:'media',status:kind==='photo'?'pending':'submitted',imageUrl:'/media.jpg'}] };
    for (const [submissionDrafts,label,displayState,short] of [[undefined,'Checking…','checking'], [[{kind,id:'media'}],'Ready for review','draft'], [[], 'Awaiting approval','pending','Pending']]) {
      const html = render({...props,clubMedia:{statuses:[],error:'',submissionDrafts}});
      assert.ok(html.includes(`data-media-status="${displayState}"`));
      assert.ok(html.includes(`<summary aria-label="${label}"`));
      assert.ok(html.includes(`<strong>${label}</strong>`), 'tapping the badge reveals the full status');
      if (short) {
        assert.ok(html.includes(`class="dancer-media-status-full">${label}</span>`));
        assert.ok(html.includes(`class="dancer-media-status-short">${short}</span>`));
      } else {
        assert.ok(html.includes(`class="dancer-media-status-face" aria-hidden="true">${label}</span>`));
        assert.doesNotMatch(html,/dancer-media-status-short/);
      }
      assert.doesNotMatch(html,/>Saved<|>Ready<|Ready to submit/);
    }
    const approved = render({...props, [kind+'s']:[{id:'media',status:'approved',imageUrl:'/media.jpg'}]});
    assert.match(approved,/data-status="approved".*<svg.*<path d="m5 12 4 4L19 6"/);
    assert.match(approved,/data-media-status="approved"/);
    assert.doesNotMatch(approved,/dancer-media-status-short/);
  }
});

test('signup distinguishes retryable checks from rejections and review-ready drafts', () => {
  for (const kind of ["photo", "video"]) {
    const props = { compact:true, expanded:true, slotEditor:true, mediaType:kind+"s", setupMinimum:kind==="photo"?3:1,
      clubMedia:{statuses:[],error:"",submissionDrafts:[{kind,id:"media"}]} };
    const card = (status,moderationStatus) => render({...props,[kind+"s"]:[{id:"media",status,moderationStatus}]});
    for (const code of ["error","moderation_error","moderation_retry"]) {
      const delayed = card(kind === "photo" ? "pending" : "submitted",code);
      assert.match(delayed, /<summary aria-label="Review delayed"/);
      assert.match(delayed, /data-status="needs_changes"/);
      assert.match(delayed, /data-media-status="delayed" class="dancer-media-status-face"/);
      assert.match(delayed, /class="dancer-media-status-face" aria-hidden="true">Review delayed</);
      assert.ok(delayed.includes(`aria-label="Retry ${kind} review"`));
      assert.doesNotMatch(delayed, /Needs changes|Not approved|Ready for review|<small[^>]*>Review delayed/);
    }
    const rejected = card("rejected","moderation_error");
    assert.match(rejected, /data-media-status="needs_changes"/);
    assert.match(card("moderating","moderating"), /data-media-status="uploading"/);
    assert.match(rejected, /Not approved/);
    assert.doesNotMatch(rejected, /Review delayed|Ready for review|Retry (photo|video) review/);
    assert.doesNotMatch(card("moderating","moderating"), /Ready for review/);
  }
});

test('completed onboarding uploads retain their server approval state while a local preview remains', () => {
  for (const kind of ['photo', 'video']) {
    for (const status of ['pending', 'submitted', 'approved']) {
      const expected = status === 'approved' ? 'approved' : 'pending';
      const label = status === 'approved' ? 'Approved' : 'Pending approval';
      for (const clubState of [undefined, { statuses: [], error: '', selectedClub: null, filterToClub: false }]) {
        const html = render({ compact: true, expanded: true, slotEditor: true, mediaType: kind + 's',
          [kind + 's']: [{ id: 'received', previewKey: 'local-preview', status, imageUrl: '/received.jpg' }],
          clubMedia: clubState,
        });
        assert.match(html, new RegExp(`data-status="${expected}"`));
        assert.match(html, new RegExp(`<summary aria-label="${label}"`));
        assert.doesNotMatch(html, /Ready to submit|data-status="draft"/);
      }
    }
  }
});

test('a completed upload without a selected-club submission remains a club draft', () => {
  for (const kind of ['photo', 'video']) {
    const html = render({ compact: true, expanded: true, slotEditor: true, mediaType: kind + 's',
      [kind + 's']: [{ id: 'received', previewKey: 'local-preview', editorVenueId: 'a', status: 'pending', imageUrl: '/received.jpg' }],
      clubMedia: { statuses: [], error: '', selectedClub: { id: 'a', name: 'Club A' }, filterToClub: true },
    });
    assert.match(html, /data-status="draft"/);
    assert.match(html, /<summary aria-label="Ready to submit · Club A"/);
  }
});

test('a failed transfer retries only its own file and status filters retain club isolation',()=>{
 let retries=0;const walk=n=>React.isValidElement(n)?[n,...React.Children.toArray(n.props.children).flatMap(walk)]:[];
 const props={...defaultProps,compact:true,expanded:true,slotEditor:true,mediaType:'photos',mediaFilter:'needs_changes',
  photos:[{id:'failed',status:'uploading',previewKey:'local',editorVenueId:'a',upload:{label:'Failed',error:'Offline',onRemove(){},onRetry(){retries++;}}},
    {id:'saved',status:'approved'}],clubMedia:{filterToClub:true,selectedClub:{id:'a',name:'A'},statuses:[{id:'saved',kind:'photo',venueId:'a',status:'approved'}],error:''}};
 const tree=Uploads(props);const controls=walk(tree);
 controls.find(n=>n.props.className==='dancer-media-upload-retry').props.onClick();assert.equal(retries,1);
 assert.equal(controls.filter(n=>n.type==='li').length,1);
 assert.equal(controls.some(n=>n.props.className==='dancer-media-slot-add'),false);
 const hidden=walk(Uploads({...props,clubMedia:{...props.clubMedia,selectedClub:{id:'b',name:'B'}}}));
 assert.equal(hidden.some(n=>n.props.className==='dancer-media-upload-retry'),false);
});

test("dashboard rows show the selected club's count and status with one Add button, no filler tiles or Edit step", () => {
  for (const section of ["photos", "videos"]) {
    const kind = section === "photos" ? "photo" : "video";
    const props = { compact:true, expanded:true, slotEditor:true, isApproved:true, dashboardLibrary:true, mediaType:section, onAdd() {} };
    const empty = render(props);
    assert.match(empty, /0 added/);
    assert.doesNotMatch(render({...props,onAdd:undefined}), /dancer-media-slot-add/);
    assert.doesNotMatch(empty, /dancer-media-empty-slot|dancer-setup-view-all/);
    assert.equal((empty.match(/class="dancer-media-slot-add"/g) || []).length, 1);
    const statuses = ["approved","pending","draft","approved"].map((submissionState,i) => ({
      id: String(i), kind, submissionState, venueId:i===3?"elsewhere":"club", status:submissionState==="draft"?"pending":submissionState
    }));
    const html = render({...props, clubMedia:{selectedClub:{id:"club",name:"Test Club"}, filterToClub:true, statuses},
      [section]:statuses.map(({id,status})=>({id,status,imageUrl:"/file-"+id+".jpg",videoUrl:"/item.mp4"}))});
    assert.match(html,/3 added/);
    assert.match(html,/data-setup-strip/);
    if (section === "videos") assert.match(html,/1–30 seconds/);
    assert.doesNotMatch(html,/file-3|dancer-thumbnail-menu|dancer-media-empty-slot|dancer-setup-view-all|profile-upload-visibility/);
    for (const state of ["approved","pending","draft"]) assert.ok(html.includes('data-status="'+state+'" data-text="true"'));
    assert.match(html,/Ready for review/);
    assert.equal((html.match(/class="dancer-media-slot-remove"/g) || []).length, 3);
    assert.equal((html.match(/class="dancer-media-slot-add"/g) || []).length, 1);
  }
});

test("dashboard previews pin or unpin using the selected club's value, never pending media", async () => {
  for (const section of ["photos","videos"]) for (const pinned of [true,false]) {
    const kind = section === "photos" ? "photo" : "video";
    const items = ["approved","pending"].map(status=>({id:status,status,isPinned:!pinned,imageUrl:"/a.jpg",videoUrl:"/v.mp4"}));
    const changes=[];
    const ui=deletionHarness({section,items,props:{compact:true, expanded:true, slotEditor:true, dashboardLibrary:true, mediaType:section,
      onMediaPinned:(...args)=>changes.push(args),
      clubMedia:{filterToClub:true,selectedClub:{id:"club",name:"Club"},statuses:items.map(item=>({...item,kind,venueId:"club",isPinned:pinned && item.status==="approved"}))}}});
    const open = index => {
      ui.controls.find(b=>b.props["aria-label"]?.startsWith((kind==="photo"?"View photo ":"Play video ")+index+":")).props.onClick();
      ui.rerender();
      return buttons(ui.preview.props.actions);
    };
    assert.equal(ui.html.includes("dancer-photo-pin-indicator"),pinned);
    assert.equal(open(2).length,0);
    ui.preview.props.onClose(); ui.rerender();
    const actions=open(1);
    const toggle=actions.find(b=>React.Children.toArray(b.props.children).join("")===(pinned?"Unpin ":"Pin ")+kind);
    assert.ok(toggle);
    toggle.props.onClick(); await ui.settle();
    assert.deepEqual(ui.requests,[{kind,id:"approved",isPinned:!pinned}]);
    assert.deepEqual(changes,[[kind,"approved",!pinned]]);
    assert.equal(ui.preview,undefined);
    ui.unmount();
  }
});

test("dashboard main badge and card order follow the selected club, including an empty main slot", () => {
  const photos = ["global","local"].map(id=>({id,status:"approved",isPrimary:id==="global",imageUrl:"/"+id+".jpg"}));
  const statuses = photos.map(item=>({...item,kind:"photo",venueId:"club",isMain:false}));
  const props = {compact:true,expanded:true,slotEditor:true,dashboardLibrary:true,mediaType:"photos",photos,
    clubMedia:{filterToClub:true,selectedClub:{id:"club",name:"Test Club"},statuses}};
  assert.doesNotMatch(render(props),/dancer-main-photo-badge/);
  statuses[1].isMain=true;
  const html=render(props);
  assert.equal((html.match(/dancer-main-photo-badge/g)||[]).length,1);
  assert.ok(html.indexOf("/local.jpg")<html.indexOf("/global.jpg"));
});
