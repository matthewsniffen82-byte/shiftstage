import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes,randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import {PublicApiError,resolveApiError} from '../src/lib/api-error-policy.ts';
import {readBoundedJsonObject} from '../src/lib/bounded-json-body.ts';
import * as videoAttribution from '../src/lib/dancr/venue-video-attribution.ts';
import * as transportation from '../src/lib/dancr/club-deal-transportation.ts';
import * as guestList from '../src/lib/dancr/guest-list.ts';
import { validateRequestTerms } from '../src/lib/dancr/request-terms.ts';
const termsAcceptance = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', userTermsAccepted: true, userTermsVersion: '2026-10-30' };
const guest={name:'Test Guest',phone:'7025550123',email:'',consent:true};
const require=createRequire(import.meta.url),NextResponse=require('next/server').NextResponse;
const dealId='11111111-1111-4111-8111-111111111111',customerId='22222222-2222-4222-8222-222222222222',cookieId='33333333-3333-4333-8333-333333333333',token='x'.repeat(43);
class RateError extends Error{retryAfterSeconds=60;}
class AttributionError extends Error{status=403;}
function load(file,imports){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../'+file,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,Request,Response,Date,Set,process:{env:{NODE_ENV:'production'}},require(name){assert.ok(name in imports,'Unknown dependency '+name);return imports[name];}});return exports;}
function fixture(options={}){
 const receipts=[],scheduled=[],calls=[],admin={async rpc(name,args){calls.push({scope:'server',name,args});return {data:{token,guestListJoined:!!args.p_guest_name && !options.unconfirmed,expiresAt:new Date(Date.now()+3600000).toISOString(),
  updates:name==='issue_guest_list_admission_pass_with_updates'?[['email',args.p_update_email,args.p_email_token],['text',args.p_update_text,args.p_text_token]].filter(row=>row[1]).map(([channel,,token])=>({channel,token,active:true})):undefined}};}},user={async rpc(name,args){calls.push({scope:'user',name,args});return options.denied?{error:{code:'42501'}}:{data:{status:'redeemed',alreadyRedeemed:!!options.already}};}};
 const context=async(_request,access)=>{calls.push({access});if(options.noAuth)throw new PublicApiError('UNAUTHORIZED','Sign in.',401);return {user:{id:customerId,email:'account@example.test',email_confirmed_at:options.verified?'2026-12-15':null},client:user,session:{access_token:'new-access'}};};
 const limit=async()=>{calls.push('limit');if(options.limited)throw new RateError('Slow down.');};
 const api=load('src/lib/dancr/admission-passes.ts',{
  './request-terms':{validateRequestTerms}, './request-terms-server':{recordRequestTerms:async (_admin,input,context)=>{ const terms=validateRequestTerms(input); calls.push({acceptance:terms,context}); if(options.consentUnavailable)throw new PublicApiError('UNAVAILABLE','Retry',503); return {id:terms.id,acceptedAt:new Date().toISOString()}; }},
  './guest-list':guestList,'./venue-update-opt-ins':load('src/lib/dancr/venue-update-opt-ins.ts',{'server-only':{},'node:crypto':{randomBytes}}),'./venue-video-attribution':videoAttribution,'server-only':{},'node:crypto':{randomBytes,randomUUID},'next/server':{NextResponse,after:fn=>scheduled.push(fn)},'./guest-visit-email':{sendGuestVisitReceipt:async (_client,receipt)=>receipts.push(receipt)},'../api-error-policy':{PublicApiError},
  './deal-redemption-attribution':{DealRedemptionAttributionError:AttributionError,async resolveDealRedemptionAttribution(_client,input){calls.push({attribution:input});if(input.sourceType==='dancer_profile')throw new AttributionError('Invalid source.');return {sourceType:'club_page',dancerId:null,shiftId:null};}},
  './deals':{async getActiveClubDealById(){return options.inactive?null:{id:dealId,venueId:dealId};}},
  './club-deal-transportation':transportation,'./deal-redemption-actions':{enforceDealGenerationRateLimit:limit},'./public-request-rate-limit':{PublicRequestRateLimitError:RateError},
  '../supabase/admin':{createAdminSupabaseClient:()=>admin},'../supabase/request':{createRequestSupabaseContext:context,getBearerToken:r=>r.headers.get('authorization')},
 });
 const route=load('app/api/deals/redeem/[token]/route.ts',{
  'next/server':{NextResponse},'@/src/lib/api':{apiError(e,f){const r=resolveApiError(e,f);return NextResponse.json(r.body,{status:r.status});}},
  '@/src/lib/dancr/deals':{getRedemptionForScanner:async()=>({status:'redeemed',isAdmissionPass:true,venue:{name:'Test venue'}})},
  '@/src/lib/supabase/admin':{createAdminSupabaseClient:()=>admin},'@/src/lib/supabase/request':{createRequestSupabaseContext:context},
  '@/src/lib/bounded-json-body':{readBoundedJsonObject},'@/src/lib/dancr/admission-passes':api,'@/src/lib/dancr/public-request-rate-limit':{enforcePublicRequestRateLimit:limit},
 });
 return {api,calls,receipts,scheduled,issue:(body={},headers={})=>api.createAdmissionPass(new Request('https://mydancr.com/api/deals/redemptions',{headers}),{dealId,transportation:'self_drive',guest,termsAcceptance,...body}),redeem:(body={arrivalVerified:true})=>route.POST(new Request('https://mydancr.com/api/deals/redeem/'+token,{method:'POST',body:JSON.stringify(body)}),{params:Promise.resolve({token})})};
}

test('guest-list acceptance is required and durably recorded before issuing a pass',async()=>{
 for(const input of [undefined,{...termsAcceptance,userTermsAccepted:false},{...termsAcceptance,userTermsVersion:'old'}]){
  const f=fixture();await assert.rejects(f.issue({termsAcceptance:input}),e=>e.status===400);assert.equal(f.calls.some(c=>c.name?.startsWith('issue_')),false);
 }
 const failed=fixture({consentUnavailable:true});await assert.rejects(failed.issue(),e=>e.status===503);assert.equal(failed.calls.some(c=>c.name?.startsWith('issue_')),false);
 const valid=fixture();const response=await valid.issue();assert.equal((await response.json()).acceptance.id,termsAcceptance.id);
 assert.ok(valid.calls.findIndex(c=>c.acceptance)<valid.calls.findIndex(c=>c.name?.startsWith('issue_')));
});
test('admission receipts are deferred, respect the form and fall back only to verified accounts',async()=>{
 for(const [fields,kind,email] of [
  [{transportation:'guest_list',guest:{...guest,email:'listed@example.test'}},'guest_list','listed@example.test'],
  [{guest:undefined,receiptEmail:'pass@example.test'},'free_entry','pass@example.test'],
  [{guest:undefined,transportation:'club_shuttle',receiptEmail:'ride@example.test'},'free_entry','ride@example.test'],
  [{guest:undefined},'free_entry','account@example.test'],
  [{transportation:'guest_list'},'guest_list','account@example.test'],
 ]){
  const f=fixture({verified:true});
  const response=await f.issue(fields,{authorization:'Bearer test'});
  assert.equal(response.status,200);assert.equal(f.receipts.length,0);
  assert.equal(f.scheduled.length,1);await f.scheduled[0]();
  const [receipt]=f.receipts;
  assert.equal(receipt.kind,kind);assert.equal(receipt.email,email);assert.equal(receipt.passToken,token);
  assert.equal(receipt.venueId,dealId);
  assert.equal((await response.text()).includes(email),false);
 }
 const anonymous=fixture();
 await anonymous.issue({guest:undefined,receiptEmail:'visitor@example.test'});
 await anonymous.scheduled[0]();assert.equal(anonymous.receipts[0].email,'visitor@example.test');
});
test('no admission receipt for missing or invalid contact, failed issuance or unconfirmed enrollment',async()=>{
 const f=fixture({unconfirmed:true});
 await f.issue({guest:undefined},{authorization:'Bearer test'});
 await f.issue({guest:{...guest,email:'listed@example.test'}});
 await assert.rejects(f.issue({guest:undefined,receiptEmail:'bad@example.test\nBcc: me@example.test'}),e=>e.status===400);
 assert.equal(f.scheduled.length,0);
 const closed=fixture({inactive:true});
 await assert.rejects(closed.issue({guest:undefined,receiptEmail:'a@example.test'}));
 assert.equal(closed.scheduled.length,0);
});
test('issuance ignores forged customer/session/venue IDs and sets a private secure guest cookie',async()=>{
 const f=fixture(),response=await f.issue({customerId:'victim',sessionId:'victim',venueId:'other'},{cookie:'mydancrAdmissionSession='+cookieId});
 assert.equal(response.status,200);const call=f.calls.find(c=>c.name==='issue_guest_list_admission_pass');
 assert.equal(call.args.p_guest_name,guest.name);assert.equal(call.args.p_phone,'+17025550123');assert.equal(call.args.p_consent,true);
 assert.equal(call.args.p_customer_id,null);assert.equal(call.args.p_session_id,cookieId);assert.equal(call.args.p_deal_id,dealId);assert.equal('p_venue_id' in call.args,false);
 assert.match(call.args.p_token,/^[A-Za-z0-9_-]{43}$/);assert.match(response.headers.get('set-cookie'),/HttpOnly/);assert.match(response.headers.get('set-cookie'),/Secure/);assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal((await response.json()).passUrl,'/deals/pass/'+token);
});
test('signed-in passes use only authenticated customer identity',async()=>{
 const f=fixture();await f.issue({customerId:'victim'},{authorization:'Bearer test'});
 assert.equal(f.calls.find(c=>c.name==='issue_guest_list_admission_pass').args.p_customer_id,customerId);
 assert.equal(f.calls.find(c=>c.access).access.role,'customer');
});
test('invalid arrival, inactive offers, unverified source and rate denial never issue passes',async()=>{
 for(const[options,body]of [[{}, {transportation:'rideshare_taxi'}],[{inactive:true},{}],[{}, {sourceType:'dancer_profile',dancerId:'forged'}],[{limited:true},{}],[{noAuth:true},{}]]){
  const f=fixture(options);await assert.rejects(f.issue(body,options.noAuth?{authorization:'Bearer invalid'}:{}));assert.equal(f.calls.some(c=>c.name?.startsWith('issue_')),false);
 }
});
test('staff redemption uses the user RPC and ignores forged ownership and verification strings',async()=>{
 const f=fixture(),response=await f.redeem({arrivalVerified:'true',venueId:'other',userId:'victim'});
 assert.equal(response.status,200);assert.equal(f.calls.find(c=>c.access).access.role,'venue');
 const call=f.calls.find(c=>c.name==='confirm_admission_pass');assert.equal(call.scope,'user');assert.deepEqual(JSON.parse(JSON.stringify(call.args)),{p_token:token,p_arrival_verified:false});
 assert.equal(f.calls.some(c=>c.scope==='server'),false);
});
test('staff authorization and rate failures do not return a success receipt',async()=>{
 for(const[options,status]of [[{noAuth:true},401],[{denied:true},403],[{limited:true},429]]){
  const f=fixture(options),r=await f.redeem();assert.equal(r.status,status);assert.equal((await r.json()).redemption,undefined);
 }
 const f=fixture({already:true});assert.equal((await(await f.redeem()).json()).alreadyRedeemed,true);
});
test('unrecognized database detail stays private',async()=>{
 const response=fixture().api.admissionError({code:'22023',message:'private token or SQL value'});
 assert.equal((await response.json()).error,'This admission pass is unavailable.');
});

test('free entry does not require joining the guest list for any eligible arrival',async()=>{
 for(const transportation of ['self_drive','autonomous_cab','club_shuttle']){
  const f=fixture();const response=await f.issue({transportation,guest:undefined});
  assert.equal(response.status,200);assert.equal((await response.json()).guestListJoined,false);
  const call=f.calls.find(c=>c.name==='issue_video_admission_pass');
  assert.equal(call.args.p_arrival_method,transportation);assert.equal('p_guest_name' in call.args,false);
 }
});
test('guest details still require valid contact information and consent when submitted',async()=>{
 for(const guest of [null,{name:' ',phone:'7025550123',consent:true},{name:'Guest',phone:'bad',consent:true},{name:'Guest',phone:'7025550123',consent:false},{name:'Guest',phone:'7025550123',email:'bad',consent:true}]){
  const f=fixture();await assert.rejects(f.issue({guest}),e=>e.status===400);assert.equal(f.calls.length,0);
 }
});

test('standalone guest-list admission requires details and uses the atomic venue registration RPC',async()=>{
 for(const guest of [undefined,null,{name:'Guest',phone:'7025550123',consent:false}]){
  const f=fixture();await assert.rejects(f.issue({transportation:'guest_list',guest}),e=>e.status===400);assert.equal(f.calls.length,0);
 }
 const f=fixture();await f.issue({transportation:'guest_list'});
 const call=f.calls.find(c=>c.name==='issue_guest_list_admission_pass');
 assert.equal(call.args.p_arrival_method,'guest_list');assert.equal(call.args.p_guest_name,guest.name);
 assert.equal(call.args.p_phone,'+17025550123');assert.equal(call.args.p_consent,true);
 assert.equal(f.calls.some(c=>c.name==='issue_video_admission_pass'),false);
});

test('guest update choices use the atomic RPC and return only their own management links',async()=>{
 const f=fixture(),response=await f.issue({guest:{...guest,email:'guest@example.test',updates:{email:true,text:false,version:'venue-updates-v1'}}});
 const call=f.calls.find(c=>c.name==='issue_guest_list_admission_pass_with_updates');assert.ok(call);
 assert.equal(call.args.p_update_email,true);assert.equal(call.args.p_update_text,false);assert.equal(call.args.p_version,'venue-updates-v1');
 assert.match(call.args.p_email_token,/^[A-Za-z0-9_-]{43}$/);assert.equal('p_venue_id' in call.args,false);
 const result=await response.json();assert.equal(result.updates.length,1);assert.equal(result.updates[0].manageUrl,'/updates/'+call.args.p_email_token);
 assert.equal(result.updates[0].channel,'email');assert.equal('p_text_token' in result,false);
 for(const updates of [{email:'true',text:false,version:'venue-updates-v1'},{email:true,text:false,version:'old'}]) {
  const invalid=fixture();await assert.rejects(invalid.issue({guest:{...guest,email:'guest@example.test',updates}}),e=>e.status===400);assert.equal(invalid.calls.length,0);
 }
});
