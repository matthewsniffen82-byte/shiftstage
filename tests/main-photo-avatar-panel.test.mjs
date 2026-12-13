import * as clubMedia from '../src/lib/dancr/club-media-status.ts';
import * as mediaLimits from '../src/lib/dancr/media-limits.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { dancerAvatarPreview } from '../app/dashboard/dancer-avatar-preview.ts';
import { dancerMainPhotoSelection } from '../app/dashboard/dancer-main-photo-selection.ts';

const code = ts.transpileModule(readFileSync('app/dashboard/DancerAvatarPanel.tsx','utf8'), { compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX} }).outputText;
const main = {id:'main',status:'approved',isPrimary:true,storagePath:'owned/main.jpg'};
function fixture({empty=false,cancel=false,refreshFails=false,saveFails=false,prepare, pending=[],menuOnly=false,onboarding=false,clubStatuses=[],selectedClubMedia}={}) {
  let profile = {id:'profile',avatar_updated_at:'version-1',avatarPhotoUrl:empty?'':'avatar.jpg',photos:[...(empty?[]:[main]),...pending.map(p=>({...p,status:'pending',isPrimary:p.is_primary}))],pending_photo_reviews:pending}, account='owner', tree, cursor=0, dirty=true;
  const slots=[], effects=[], requests=[], exports={};
  const jsx=(type,props)=>({type,props});
  const window=new EventTarget();
  const hooks={
    useRef(initial){return slots[cursor++] ||= {current:initial};}, useContext(){return ()=>{};},
    useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{if(!Object.is(value,slots[i])){slots[i]=value;dirty=true;}}];},
    useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((value,n)=>!Object.is(value,old.deps[n]))){effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});}},
  };
  vm.runInNewContext(code,{exports,Error,AbortController,DOMException,FormData,File,atob,Uint8Array,window,
    require(name){
      if(name==='react')return hooks;if(name==='react/jsx-runtime')return {jsx,jsxs:jsx};
      if(name==='./DashboardShared')return {AvatarUploadBusyContext:{}};
      if(name==='./DancerPhotoPanel')return {dancerPhotoItemsFromProfile:p=>p.photos||[]};
      if(name==='./dancer-avatar-preview')return {dancerAvatarPreview};
      if(name==='./dancer-main-photo-selection')return {dancerMainPhotoSelection};
      if(name==='./DancerPhotoPreview')return {default:'img'};
      if(name==='@/src/lib/dancr/club-media-status')return clubMedia;
      if(name==='@/src/lib/dancr/media-limits')return mediaLimits;
      if(name==='./profile-photo-crop')return {cropProfilePhoto:async(_file,_signal,assertOwner,ratio,_preview,onCrop)=>{assert.equal(ratio,1);assertOwner();if(!cancel)onCrop({x:0,y:.125,width:1,height:.75});}};
      if(name==='./dashboard-session')return {
        DASHBOARD_SESSION_KEY:'session',readSession:()=>({account:{id:account,role:'dancer'}}),
        requestDashboardJson:async(url,options)=>{requests.push({url,options});if(url.endsWith('/preview'))return prepare?prepare():{imageDataUrl:'data:image/jpeg;base64,aW1hZ2U='};if(saveFails)throw Error('Your main photo changed. Refresh.');return {saved:true};},
        requestDancerProfileJson:async()=>{if(refreshFails)throw Error('offline');return {profile:{...profile,avatarPhotoUrl:'new-crop.jpg',avatar_updated_at:'version-2'}};},
      };
      throw Error(name);
    },
  });
  function render(){do{dirty=false;cursor=0;tree=exports.DancerAvatarPanel({profile,menuOnly,onboarding,clubStatuses,clubMedia:selectedClubMedia,onProfileChange:p=>{profile=p;dirty=true;}});effects.splice(0).forEach(fn=>fn());}while(dirty);}
  const nodes=(n=tree)=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).filter(Boolean).flatMap(child=>nodes(child))];
  const settle=async()=>{await new Promise(resolve=>setImmediate(resolve));render();};
  render();return {nodes,requests,settle,update(next){profile={...profile,...next};dirty=true;render();},click(){nodes().find(n=>n.type==='button').props.onClick();render();},changeAccount(){account='other';},unmount(){slots.forEach(s=>s?.cleanup?.());},
    get image(){return nodes().find(n=>n.type==='img')?.props.src;},get status(){return nodes().find(n=>n.props?.role==='status')?.props.children;},get busy(){return tree.props['aria-busy'];}};
}
test('avatar setup has no separate file input and waits for main photo checks',()=>{const ui=fixture({empty:true});assert.equal(ui.nodes().some(n=>n.type==='input'),false);assert.equal(ui.nodes().find(n=>n.type==='button').props.disabled,true);assert.equal(ui.image,undefined);});

test('setup avatar follows its main photo submission instead of claiming approval before Submit',()=>{
 const selectedClubMedia={error:'',statuses:[],filterToClub:false,submissionDrafts:[{id:'new-main',kind:'photo'}]};
 const ui=fixture({empty:true,pending:[{id:'new-main',is_primary:true,status:'pending_review',avatarPreviewUrl:'/face.jpg'}],selectedClubMedia});
 assert.equal(ui.nodes()[0].props['data-avatar-state'],'draft');
 assert.equal(ui.nodes().filter(node=>node.props.children==='Automatically created from your main photo. Doesn’t count toward the 3 photos.').length,1);
 assert.equal(ui.nodes().some(node=>node.props.children==='Awaiting approval.'),false);
 selectedClubMedia.submissionDrafts=[];ui.update({});
 assert.equal(ui.nodes()[0].props['data-avatar-state'],'pending');
 assert.ok(ui.nodes().some(node=>node.props.children==='Awaiting approval.'));
});

test('a club-specific main supplies its own avatar and cannot call the global crop endpoint', async () => {
  const selectedClubMedia = { filterToClub: true, selectedClub: { id: 'b', name: 'Club B' }, error: '', statuses: [{ id: 'club-main', kind: 'photo', venueId: 'b', status: 'approved', isMain: true }] };
  const ui = fixture({ selectedClubMedia, pending: [{ id: 'other-pending', is_primary: true, status: 'pending_review', avatarPreviewUrl: '/other-avatar.jpg' }] });
  ui.update({ photos: [main, { ...main, id: 'club-main', isPrimary: false, imageUrl: '/club-main.jpg' }] });
  assert.equal(ui.image, '/club-main.jpg');
  assert.equal(ui.nodes().find(n => n.type === 'button').props.disabled, true);
  ui.click(); await ui.settle();
  assert.equal(ui.requests.length, 0);
});

test('the shared main uses its saved avatar crop without showing another pending avatar', () => {
  const selectedClubMedia = { filterToClub: true, selectedClub: { id: 'b', name: 'Club B' }, error: '', statuses: [{ id: 'main', kind: 'photo', venueId: 'b', status: 'approved', isMain: true }] };
  const ui = fixture({ selectedClubMedia, pending: [{ id: 'other-pending', is_primary: true, status: 'pending_review', avatarPreviewUrl: '/other-avatar.jpg' }] });
  ui.update({ avatarPhotoFocalX: 43, avatarPhotoFocalY: 37 });
  assert.equal(ui.image, 'avatar.jpg');
  assert.equal(ui.nodes().find(n => n.type === 'img').props.style.objectPosition, '43% 37%');
});

test('the selected club’s draft avatar stays in the same batch as its main photo', () => {
  const selectedClubMedia = { filterToClub: true, selectedClub: { id: 'b', name: 'Club B' }, error: '', statuses: [{ id: 'new-main', kind: 'photo', venueId: 'b', status: 'pending', submissionState: 'draft', isMain: true }] };
  const ui = fixture({ selectedClubMedia, pending: [{ id: 'new-main', is_primary: true, status: 'pending_review', avatarPreviewUrl: '/new-avatar.jpg' }] });
  assert.equal(ui.image, '/new-avatar.jpg');
  assert.equal(ui.nodes()[0].props['data-avatar-state'], 'draft');
  assert.ok(ui.nodes().some(n => n.props.children === 'Automatically created from your main photo. Doesn’t count toward the 3 photos.'));
});

test('unavailable club media cannot display the global avatar', () => {
  for (const extra of [{ selectedClub: null }, { loading: true }, { error: 'Offline' }]) {
    const ui = fixture({ selectedClubMedia: { filterToClub: true, selectedClub: { id: 'b', name: 'Club B' }, error: '', statuses: [{ id: 'main', kind: 'photo', venueId: 'b', status: 'approved', isMain: true }], ...extra } });
    assert.equal(ui.image, undefined);
    assert.equal(ui.nodes().find(n => n.type === 'button').props.disabled, true);
  }
});

test('avatar points to the rejected main photo rather than promising final approval',()=>{
  const ui=fixture({pending:[{id:'pending-main',status:'pending_review',is_primary:true,avatarPreviewUrl:'/private.jpg'}],
    clubStatuses:[{id:'pending-main',kind:'photo',status:'rejected',venueName:'Spearmint Rhino'}]});
  assert.ok(ui.nodes().some(n=>n.type==='p'&&n.props.children==='Update your main photo for club approval.'));
  assert.equal(ui.nodes().some(n=>n.props.children==='Waiting for final approval'),false);
  assert.equal(ui.nodes().find(n=>n.type==='button').props.disabled,true);
});
test('main photo menu retains avatar crop without rendering a separate avatar panel',async()=>{
  const ui=fixture({menuOnly:true});
  assert.equal(ui.nodes().some(n=>n.type==='article'||n.type==='img'),false);
  assert.equal(ui.nodes().find(n=>n.type==='button').props.children,'Adjust avatar crop');
  ui.click();await ui.settle();assert.ok(ui.requests.some(r=>r.url.endsWith('/crop')));
});
test('pending avatar stays a preview and cannot expose the crop action in the photo menu',()=>{
  const ui=fixture({menuOnly:true,pending:[{id:'pending-main',is_primary:true,status:'pending_review',avatarPreviewUrl:'/pending.jpg'}]});
  assert.equal(ui.nodes().length,0);
});
test('setup avatar waits for submission before announcing approval is pending',()=>{
  const selectedClubMedia={statuses:[],error:''};
  const ui=fixture({onboarding:true,empty:true,selectedClubMedia,pending:[{id:'main',is_primary:true,status:'pending_review',avatarPreviewUrl:'/preview.jpg'}]});
  assert.ok(ui.nodes().some(n=>n.props.children==='Automatically created from your main photo. Doesn’t count toward your 3 required photos.'));
  const awaiting=()=>ui.nodes().some(n=>n.props.children==='Awaiting approval.');
  assert.equal(awaiting(),false);
  selectedClubMedia.submissionDrafts=[{id:'main',kind:'photo'}];ui.update({});
  assert.equal(awaiting(),false);
  selectedClubMedia.submissionDrafts=[];ui.update({});
  assert.equal(awaiting(),true);
});

test('checked main photo displays its private avatar while still pending club approval', async()=>{
  const ui=fixture({empty:true,pending:[{id:'pending-main',is_primary:true,status:'pending_review',avatarPreviewUrl:'/private-avatar.jpg'}]});
  assert.equal(ui.image,'/private-avatar.jpg');
  assert.equal(ui.nodes()[0].props['data-avatar-state'],'pending');
  assert.equal(ui.nodes().find(n=>n.type==='button').props.disabled,true);
  assert.ok(ui.nodes().some(n=>n.type==='p'&&n.props.children==='Awaiting approval.'));
  ui.click();await ui.settle();assert.equal(ui.requests.length,0,'preview does not publish or crop unapproved media');
});

test('a new main photo fills the avatar circle immediately and updates when its face crop arrives', async () => {
  const review = { id: 'new-main', is_primary: true, status: 'moderating', previewUrl: '/private-main.jpg' };
  for (const selectedClubMedia of [undefined, { filterToClub: true, selectedClub: { id: 'club', name: 'Club' }, error: '', statuses: [
    { id: 'new-main', kind: 'photo', venueId: 'club', status: 'pending', submissionState: 'submitted', isMain: true },
  ] }]) {
    const ui = fixture({ empty: true, pending: [review], selectedClubMedia });
    assert.equal(ui.image, '/private-main.jpg');
    assert.equal(ui.nodes().find(n => n.type === 'img').props.style.objectPosition, '50% 25%');
    assert.equal(ui.nodes().find(n => n.type === 'button').props.disabled, true);
    assert.ok(ui.nodes().some(n => n.props.children === 'Preparing your avatar…'));
    ui.update({ pending_photo_reviews: [{ ...review, status: 'pending_review', avatarPreviewUrl: '/private-face.jpg' }] });
    assert.equal(ui.image, '/private-face.jpg');
    assert.equal(ui.nodes().find(n => n.type === 'img').props.style.objectPosition, '50% 50%');
    assert.equal(ui.nodes().find(n => n.type === 'button').props.disabled, true);
    ui.click(); await ui.settle();
    assert.equal(ui.requests.length, 0, 'the preview cannot publish or crop the pending photo');
  }
});

test('the newest main-photo preview replaces the old avatar and disappears on cancellation', () => {
  const ui = fixture({ pending: [{ id: 'replacement', is_primary: true, status: 'moderating', previewUrl: '/replacement.jpg' }] });
  assert.equal(ui.image, '/replacement.jpg');
  ui.update({ pending_photo_reviews: [], photos: [main] });
  assert.equal(ui.image, 'avatar.jpg');
  for (const status of ['rejected', 'removed']) {
    ui.update({ pending_photo_reviews: [{ id: 'replacement', is_primary: true, status, previewUrl: '/replacement.jpg' }] });
    assert.equal(ui.image, 'avatar.jpg');
  }
});
test('pending replacement avatar replaces the preview only and restores the approved avatar when removed',()=>{
  const ui=fixture({pending:[{id:'replacement',is_primary:true,status:'pending_review',avatarPreviewUrl:'/replacement-avatar.jpg'}]});
  assert.equal(ui.image,'/replacement-avatar.jpg');
  ui.update({pending_photo_reviews:[],photos:[main]});
  assert.equal(ui.image,'avatar.jpg');
  assert.equal(ui.nodes()[0].props['data-avatar-state'],'approved');
  assert.equal(ui.nodes().find(n=>n.type==='button').props.disabled,false);
});
for(const pending of [
  [{id:'checking',is_primary:true,status:'moderating',avatarPreviewUrl:'/not-ready.jpg'}],
  [{id:'gallery',is_primary:false,status:'pending_review',avatarPreviewUrl:'/gallery.jpg'}],
  [{id:'newer',is_primary:true,status:'moderating'},{id:'older',is_primary:true,status:'pending_review',avatarPreviewUrl:'/older.jpg'}],
])test('unchecked, gallery and superseded main photos cannot become the avatar preview: '+pending[0].id,()=>{
  assert.equal(fixture({empty:true,pending}).image,undefined);
});
test('adjust crop submits only source identity, version and coordinates, then displays saved avatar',async()=>{const ui=fixture();ui.click();await ui.settle();const post=ui.requests.find(r=>r.url.endsWith('/crop'));assert.deepEqual(JSON.parse(post.options.body),{photoId:'main',sourcePath:'owned/main.jpg',expectedAvatarUpdatedAt:'version-1',crop:{x:0,y:.125,width:1,height:.75}});assert.equal(ui.image,'new-crop.jpg');assert.equal(ui.busy,false);});
test('canceling the crop leaves the avatar unchanged and writes nothing',async()=>{const ui=fixture({cancel:true});ui.click();await ui.settle();assert.equal(ui.requests.length,1);assert.equal(ui.image,'avatar.jpg');assert.match(ui.status,/canceled/);});
test('acknowledged save survives refresh failure without another upload',async()=>{const ui=fixture({refreshFails:true});ui.click();await ui.settle();assert.match(ui.status,/crop saved.*Reload/);assert.equal(ui.requests.length,2);});
test('failed or stale saves keep the current avatar and explain the error',async()=>{const ui=fixture({saveFails:true});ui.click();await ui.settle();assert.equal(ui.image,'avatar.jpg');assert.match(ui.status,/changed/);assert.equal(ui.busy,false);});
for(const action of ['changeAccount','unmount'])test('duplicate clicks and '+action+' cannot submit a stale crop',async()=>{let resolve;const ui=fixture({prepare:()=>new Promise(r=>{resolve=r;})});ui.click();ui.click();assert.equal(ui.requests.length,1);ui[action]();resolve({imageDataUrl:'data:image/jpeg;base64,aW1hZ2U='});await ui.settle();assert.equal(ui.requests.length,1);});
