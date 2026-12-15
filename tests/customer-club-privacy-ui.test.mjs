import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync('app/dashboard/CustomerClubPrivacyPanel.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const club={venue_id:'club',venue_name:'Club A',following:true,active:true,share:{name:'Guest',email:'guest@example.test',city:'Miami',consentedAt:'2026-10-01'},subscriptions:[
  {id:'email',channel:'email',destination:'guest@example.test',consentedAt:'2026-10-01',withdrawnAt:null,canRestart:true},
  {id:'text',channel:'text',destination:'+17025550123',consentedAt:'2026-10-01',withdrawnAt:null,canRestart:true},
]};
function fixture() {
  const slots=[],calls=[];let index=0,effects=[],dirty=true,tree,sessionId='guest';
  let respond=async(_,options)=>options.method==='POST'?{ok:true}:{clubs:[club],hasMore:false,verifiedEmail:'guest@example.test'};
  const hooks={
    useState(initial){const i=index++;if(!(i in slots))slots[i]={value:initial};return [slots[i].value,next=>{const value=typeof next==='function'?next(slots[i].value):next;if(!Object.is(value,slots[i].value)){slots[i].value=value;dirty=true;}}];},
    useRef(initial){const i=index++;return slots[i]||=( {current:initial});},
    useEffect(fn,deps){const i=index++,previous=slots[i];if(!previous||deps.some((d,j)=>!Object.is(d,previous.deps[j])))effects.push(()=>{previous?.cleanup?.();slots[i]={deps,cleanup:fn()};});},
  };
  const jsx=(type,props)=>({type,props}),exports={};
  const listeners=new Map();
  vm.runInNewContext(code,{exports,crypto,FormData:class {constructor(form){this.get=k=>form[k];}},AbortController,Date,Error,Event,window:{addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),dispatchEvent:event=>listeners.get(event.type)?.()},require:name=>name==='react'?hooks:name==='react/jsx-runtime'?{jsx,jsxs:jsx}:name==='@/src/lib/dancr/customer-club-privacy'?{CLUB_PRIVACY_CHANGED_EVENT:'privacy-changed'}:name==='@/src/lib/dancr/venue-update-preferences'?{VENUE_UPDATE_CONSENT_VERSION:'venue-updates-v1'}:name==='@/src/lib/dancr/venue-customers'?{VENUE_SHARING_CONSENT_VERSION:'venue-customer-sharing-v1'}:name==='./dashboard-session'?{
    readSession:()=>({account:{id:sessionId}}),requestDashboardJson:(url,options)=>{calls.push({url,options});return respond(url,options);},
  }: {}});
  function render(){for(let n=0;dirty&&n<30;n++){dirty=false;index=0;effects=[];tree=exports.default({accountId:'guest'});effects.forEach(fn=>fn());}assert.equal(dirty,false);return tree;}
  function nodes(node=tree){return node&&typeof node==='object'?[node,...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(child=>nodes(child))]:[];}
  async function settle(){for(let n=0;n<8;n++){await Promise.resolve();render();}}
  render();
  return {calls,nodes,render,settle,
    open(){tree.props.onToggle({currentTarget:{open:true}});render();},
    choice(label){return nodes().find(n=>n.props?.role==='switch' && n.props['aria-label'].startsWith(label));},
    submit(fields) {nodes().find(n=>n.type==='form').props.onSubmit({preventDefault(){},currentTarget:fields});render();},
    button(label){return nodes().find(n=>n.type==='button'&&[n.props.children].flat(Infinity).join('')===label);},
    status(){return nodes().filter(n=>n.props?.role==='status').map(n=>n.props.children).join(' ');},
    text(){return nodes().flatMap(n=>[n.props?.children].flat(Infinity).filter(v=>typeof v==='string')).join(' ');},
    respondWith(fn){respond=fn;},switchAccount(){sessionId='other';},
    unmount(){slots.forEach(s=>s.cleanup?.());},
  };
}
test('privacy loads only when opened and shows independent contact, email and text choices',async()=>{
  const f=fixture();assert.equal(f.calls.length,0);f.open();await f.settle();
  assert.equal(f.calls[0].options.expectedRole,'customer');assert.ok(f.choice('Shared contact details').props['aria-checked']);assert.ok(f.choice('Email updates').props['aria-checked']);assert.ok(f.choice('Text updates').props['aria-checked']);
  assert.match(f.text(),/Guest.*guest@example.test/);
});
test('stopping contact sharing leaves update channels enabled',async()=>{
  const f=fixture();f.open();await f.settle();f.choice('Shared contact details').props.onClick();await f.settle();
  assert.deepEqual(JSON.parse(f.calls[1].options.body),{action:'stop_sharing',venueId:'club'});
  assert.equal(f.choice('Shared contact details')?.props['aria-checked']??false,false);assert.ok(f.choice('Email updates').props['aria-checked']);assert.ok(f.choice('Text updates').props['aria-checked']);assert.match(f.status(),/Contact sharing stopped/);
});
test('stopping email waits for success and never changes text or contact sharing',async()=>{
  const f=fixture();f.open();await f.settle();let resolve;f.respondWith(()=>new Promise(done=>{resolve=done;}));
  f.choice('Email updates').props.onClick();f.render();assert.equal(f.choice('Email updates').props.disabled,true);
  f.choice('Email updates').props.onClick();assert.equal(f.calls.length,2);
  resolve({ok:true});await f.settle();assert.equal(f.choice('Email updates')?.props['aria-checked']??false,false);assert.ok(f.choice('Text updates').props['aria-checked']);assert.ok(f.choice('Shared contact details').props['aria-checked']);
});
test('a failed save retains the prior preferences and permits a retry',async()=>{
  const f=fixture();f.open();await f.settle();f.respondWith(async()=>{throw new Error('Could not save');});
  f.choice('Text updates').props.onClick();await f.settle();assert.ok(f.choice('Text updates').props['aria-checked']);assert.equal(f.choice('Text updates').props.disabled,false);assert.match(f.text(),/Could not save/);assert.doesNotMatch(f.status(),/stopped/);
});
for(const action of ['switchAccount','unmount'])test(`late preference results are ignored after ${action}`,async()=>{
  const f=fixture();let resolve;f.respondWith(()=>new Promise(done=>{resolve=done;}));f.open();f[action]();resolve({clubs:[club],hasMore:false});await f.settle();
  assert.equal(f.choice('Shared contact details')?.props['aria-checked']??false,false);if(action==='unmount')assert.equal(f.calls[0].options.signal.aborted,true);
});
test('an account without club permissions shows only the empty state and no update-link form', async () => {
  const f = fixture();
  f.respondWith(async () => ({ clubs: [], hasMore: false, verifiedEmail: 'guest@example.test' }));
  f.open();
  await f.settle();
  assert.match(f.text(), /No club contact permissions to manage/);
  assert.equal(f.nodes().some(node => node.type === 'form' || node.type === 'input'), false);
});

const blankClub={...club,share:null,subscriptions:[]};
async function openClub(row=blankClub) {
  const f=fixture(); f.respondWith(async()=>({clubs:[row],hasMore:false,verifiedEmail:'guest@example.test'}));
  f.open(); await f.settle(); return f;
}
test('all three choices start off for followed clubs and cancellation sends no request',async()=>{
  const f=await openClub();
  for(const label of ['Shared contact details','Email updates','Text updates']) {
    const choice=f.choice(label);
    assert.equal(choice.props['aria-checked'],false);assert.equal(choice.props.disabled,false);
    choice.props.onClick();f.render();assert.equal(f.choice(label).props['aria-checked'],false);
    const consent=f.nodes().find(n=>n.props?.name==='consent');
    assert.equal(consent.props.required,true);assert.ok(!consent.props.defaultChecked);
    f.submit({});f.button('Cancel').props.onClick();f.render();
    assert.ok(!f.nodes().some(n=>n.type==='form'));assert.equal(f.calls.length,1);
  }
});
test('sharing uses the saved club flow and never enables direct updates',async()=>{
  const f=await openClub();f.choice('Shared contact details').props.onClick();f.render();
  f.respondWith(async()=>({share:{name:'Guest',city:'Miami',email:'guest@example.test',consented_at:'2026-12-01'}}));
  f.submit({name:'Guest',city:'Miami',consent:'on'});await f.settle();
  assert.equal(f.calls[1].url,'/api/customer/venue-sharing');
  const body=JSON.parse(f.calls[1].options.body);
  assert.equal(body.sharing,true);assert.equal(body.consent,true);assert.equal(body.venueId,'club');
  assert.equal(body.consentVersion,'venue-customer-sharing-v1');assert.equal(body.email,'guest@example.test');
  assert.ok(f.choice('Shared contact details').props['aria-checked']);
  assert.equal(f.choice('Email updates').props['aria-checked'],false);
});
for(const channel of ['email','text'])test('fresh '+channel+' consent is scoped to one contact and can be withdrawn',async()=>{
  const f=await openClub();const label=channel==='text'?'Text updates':'Email updates';
  f.choice(label).props.onClick();f.render();
  const destination=channel==='text'?'+17025550123':'guest@example.test';
  f.respondWith(async()=>({subscription:{id:'new',destination,channel,canRestart:true,consentedAt:'2026-12-01',withdrawnAt:null}}));
  f.submit({consent:'on',phone:'+17025550123'});await f.settle();
  const body=JSON.parse(f.calls[1].options.body);
  assert.equal(body.venueId,'club');assert.equal(body.channel,channel);assert.equal(body.destination,destination);
  assert.equal(body.consentVersion,'venue-updates-v1');assert.equal(body.consent,true);
  assert.equal(f.nodes().filter(n=>n.props?.['aria-checked']).length,1);
  f.choice(label).props.onClick();await f.settle();assert.equal(f.choice(label).props['aria-checked'],false);
  assert.deepEqual(JSON.parse(f.calls[2].options.body),{action:'stop_updates',subscriptionId:'new'});
  f.choice(label).props.onClick();f.render();f.submit({consent:'on'});await f.settle();
  const restart=JSON.parse(f.calls[3].options.body);
  assert.equal(restart.subscriptionId,'new');assert.notEqual(restart.consentId,body.consentId);
});
test('unfollowed clubs and linked contacts explain unavailable grants without blocking withdrawal',async()=>{
  const f=await openClub({...blankClub,following:false,subscriptions:[{...club.subscriptions[1],canRestart:false}]});
  assert.ok(f.choice('Shared contact details').props.disabled);assert.match(f.text(),/Follow this club/);
  assert.equal(f.choice('Text updates').props.disabled,false);
  f.respondWith(async()=>({ok:true}));f.choice('Text updates').props.onClick();await f.settle();
  assert.ok(f.choice('Text updates').props.disabled);assert.match(f.text(),/only stop/);
});
test('failed confirmation keeps the form and inline retry with its own switch',async()=>{
  const f=await openClub();f.choice('Email updates').props.onClick();f.render();
  f.respondWith(async()=>{throw new Error('Please try again');});
  f.submit({consent:'on'});await f.settle();
  const formRow=f.nodes().find(n=>n.props?.className==='customer-privacy-choice' && n.props.children.some(c=>c?.type==='form'));
  assert.ok(formRow.props.children.some(c=>c?.props?.role==='alert'));
  assert.equal(f.choice('Email updates').props['aria-checked'],false);
  f.button('Cancel').props.onClick();f.render();assert.doesNotMatch(f.text(),/Please try again/);
});
