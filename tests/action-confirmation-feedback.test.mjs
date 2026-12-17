import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import {CUSTOMER_EMAIL_CONSENT_VERSION,CUSTOMER_FOLLOW_ALERTS,CUSTOMER_FOLLOW_EMAIL_CONSENT_TEXT,customerNotificationSettings} from '../src/lib/dancr/customer-notification-preferences.ts';
const require=createRequire(import.meta.url),source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const walk=node=>Array.isArray(node)?node.flatMap(walk):React.isValidElement(node)?[node,...walk(typeof node.type==='function'?node.type(node.props):node.props.children)]:[];
const flush=()=>new Promise(done=>setImmediate(done));
function fixture(vipMode=false,sessionId='user'){
 const slots=[],effects=[],requests=[],pending=[];let cursor=0;
 let body=source('app/dashboard/CustomerDashboardPanels.tsx');
 body=body.slice(body.indexOf('export function CustomerPreferencesPanel('))+'\nexports.Component=CustomerPreferencesPanel;';
 const exports={},storage=new Map(),props={vipMode,profile:{userId:'user',notificationSettings:{},notificationDelivery:{emailAvailable:true}}};
 const request=options=>{requests.push(JSON.parse(options.body));return new Promise((resolve,reject)=>pending.push({resolve,reject}));};
 vm.runInNewContext(ts.transpileModule(body,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{
  exports,require,AbortController,String,Boolean,Array,Object,JSON,Error,
  useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v;}];},
  useRef(initial){const i=cursor++;return slots[i]??=( {current:initial} );},useEffect:fn=>effects.push(fn),useMemo:fn=>fn(),
  window:{addEventListener(){},removeEventListener(){},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}},
  readSession:()=>({accessToken:'test',account:{id:sessionId}}),requestCustomerProfileJson:request,
  customerPushDeviceEnabled:async()=>false,customerPushSupportMessage:()=>'',enableCustomerPush:async()=>{},disableCustomerPush:async()=>{},
  CUSTOMER_EMAIL_CONSENT_VERSION,CUSTOMER_FOLLOW_ALERTS,CUSTOMER_FOLLOW_EMAIL_CONSENT_TEXT,customerNotificationSettings,CustomerDashboardIcon:()=>null,
 });
 function render(){cursor=0;effects.length=0;return exports.Component(props);}
 render();effects.splice(0).forEach(f=>f());
 const find=predicate=>walk(render()).find(predicate);
 return{requests,pending,find,switch:()=>find(n=>n.props.role==='switch'&&n.props['aria-label']==='Follow alerts')};
}
test('notification switches confirm only persisted values and recover after failures',async()=>{
 const f=fixture();f.switch().props.onClick();await flush();
 assert.equal(f.switch().props['aria-busy'],true);assert.notEqual(f.switch().props['data-action-state'],'success');
 f.pending[0].resolve({profile:{notificationSettings:{followAlertsEnabled:false}}});await flush();
 assert.equal(f.switch().props['data-action-state'],'success');assert.equal(f.switch().props['aria-checked'],false);
 f.switch().props.onClick();await flush();f.pending[1].reject(new Error('Try again.'));await flush();
 assert.equal(f.switch().props['aria-checked'],false);assert.notEqual(f.switch().props['data-action-state'],'success');assert.ok(f.find(n=>n.props.role==='alert'));
});
test('VIP uses the same saved settings without guest navigation or duplicate headings',async()=>{
 const vip=fixture(true);
 assert.equal(vip.find(n=>n.type==='h2'||n.type==='a'),undefined);
 // The guest accordion owns the title. Neither panel should repeat it.
 assert.match(source('app/dashboard/DashboardClient.tsx'), /<summary>Notification preferences [^]*?<\/summary>\s*\{state\.profile \? <CustomerPreferencesPanel\b/);
 assert.equal(fixture().find(n=>n.type==='h2'),undefined);
 vip.switch().props.onClick();
 assert.deepEqual(vip.requests,[{notificationSettings:{followAlertsEnabled:false}}]);
 vip.pending[0].resolve({profile:{userId:'user',notificationSettings:{followAlertsEnabled:false}}});
 await flush();
 assert.equal(vip.switch().props['aria-checked'],false);
 assert.equal(vip.switch().props['data-action-state'],'success');
 const changed=fixture(true,'someone-else');
 changed.switch().props.onClick();
 assert.equal(changed.requests.length,0);
});
