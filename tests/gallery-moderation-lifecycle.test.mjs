import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { createHash, randomUUID } from 'node:crypto';

import { loadAvatarGateway } from './helpers/avatar-publication-fixture.mjs';
import { PublicApiError } from '../src/lib/api-error-policy.ts';
import { loadGalleryGateway } from './helpers/gallery-publication-fixture.mjs';
import * as serverJobs from '../src/lib/server-job.ts';
import * as photoContentPolicy from '../src/lib/dancr/photo-content-policy-core.ts';
import { mediaReview } from './helpers/media-review-label.mjs';
import * as mediaIdentity from '../src/lib/dancr/media-identity-core.ts';

const source=readFileSync(new URL('../src/lib/dancr/image-moderation.ts',import.meta.url),'utf8');
const storageReceipt={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/lib/dancr/storage-upload-receipt.ts',import.meta.url),'utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText,{exports:storageReceipt,Error});
const version='2020-01-01T00:00:00Z';
const claimedVersion='2020-01-01T00:00:01.001Z';
function scenario({defer=false,avatar=false,attemptCount=1,stateResponseLoss='',stateResponseStatus='pending_review',replayStatus='',retry=false,uploadBucket='',uploadFailure='',receiptKind='valid',displayFailure=false,concurrentDecision=''}={}) {
  const events=[],files=new Set(),record=retry?{
    id:'record',user_id:'owner',upload_context:avatar?'profile_avatar':'profile_gallery:1',temporary_storage_path:'owner/profile/temp.jpg',
    decision:'review',status:'moderating',updated_at:claimedVersion,locked_at:claimedVersion,attempt_count:attemptCount+1,avatar_expected_path:'avatar',avatar_expected_updated_at:version,
  }:{};
  if (replayStatus) Object.assign(record, {id:'record', user_id:'owner', idempotency_key:createHash('sha256').update('synthetic').digest('hex'), decision:'review', status:replayStatus, upload_context:avatar?'profile_avatar':'profile_gallery:1', reason_codes:[], error_code:'provider_timeout'});
  if(retry)files.add(record.temporary_storage_path);
  let writeFailed=false,rpcVersion;
  const transportError=Object.assign(new Error('synthetic state response lost'),{code:'08006'});
  const client={
    from(table) {
      let operation='select',value,single=false;
      const filters=[];
      const q={
        select(){return q;},eq(k,v){filters.push(row=>row[k]===v);return q;},neq(k,v){filters.push(row=>row[k]!==v);return q;},
        in(k,values){filters.push(row=>values.includes(row[k]));return q;},is(k,v){filters.push(row=>row[k]===v);return q;},
        limit(){return q;},order(){return q;},
        insert(v){operation='insert';value=v;return q;},update(v){operation='update';value=v;return q;},
        single(){single=true;return execute();},maybeSingle(){single=true;return execute();},
        then(resolve,reject){return execute().then(resolve,reject);},
      };
      async function execute(){
        if(table==='dancer_profiles')return {data:{id:'profile',user_id:'owner',avatar_storage_path:'avatar',avatar_updated_at:version},error:null};
        if(table==='dancer_photos')return {data:[],error:null};
        if(table==='notifications')return {data:[],error:null};
        assert.equal(table,'image_moderation_records');
        if(operation==='insert')Object.assign(record,{id:'record',updated_at:version,...value});
        const found=record.id&&filters.every(f=>f(record));
        if(operation==='update'&&found){
          const fail=stateResponseLoss&&!writeFailed&&value.status===stateResponseStatus;
          if(fail)writeFailed=true;
          if(fail&&stateResponseLoss==='before')return {data:null,error:transportError};
          Object.assign(record,value);events.push('state:'+value.status);
          if(fail)return {data:null,error:transportError};
        }
        return {data:single?(found?{...record}:null):(found?[{...record}]:[]),error:null};
      }
      return q;
    },
    async rpc(_name,input){
      rpcVersion=input.p_expected_updated_at;
      assert.equal(rpcVersion,record.updated_at,'Publisher must receive the version returned by the worker claim');
      return {data:null,error:{code:'40001',message:'synthetic conflict'}};
    },
    storage:{from(bucket){return {
      async upload(path,_data,options){
        assert.equal(options.upsert,false);events.push('upload:'+bucket);
        const targeted=bucket===uploadBucket;
        if(targeted&&uploadFailure==='before')return {data:null,error:transportError};
        files.add(path);
        if(targeted&&uploadFailure==='after')return {data:null,error:transportError};
        if(targeted&&uploadFailure==='throw')throw transportError;
        const receipts={valid:{path,fullPath:bucket+'/'+path},legacy:{path},null:null,undefined:undefined,empty:{},array:[],boolean:false,foreignPath:{path:'different/path.jpg'},foreignBucket:{path,fullPath:'wrong-bucket/'+path}};
        return {data:receipts[targeted?receiptKind:'valid'],error:null};
      },
      async download(path){assert.ok(files.has(path));return {data:new Blob(['synthetic'],{type:'image/jpeg'}),error:null};},
      async remove(paths){for(const path of paths)files.delete(path);events.push('remove:'+bucket);return {error:null};},
    };}},
  };
  const deps={
    createHash,randomUUID,PublicApiError,...serverJobs,...loadGalleryGateway(),...loadAvatarGateway(),...storageReceipt,...photoContentPolicy,...mediaIdentity,...mediaReview,
    validateAndPrepareDancrImage:async()=>({sha256:'synthetic',storageFileName:'image.jpg',buffer:Buffer.from('synthetic'),contentType:'image/jpeg'}),
    resolvePhotoPublicationIntent:async()=>({mode:'add',replacementPhotoId:null}),
    MAX_DANCER_PROFILE_PHOTOS:50,ACTIVE_IMAGE_MODERATION_STATUSES:[],
    isProfileAvatarUploadContext:()=>avatar,
    profilePhotoSlotFromUploadContext:()=>({isPrimary:false,sortOrder:1}),
    profilePhotoUploadContext:()=> 'profile_gallery:1',
    prepareFaceCenteredAvatar:async image=>({...image,buffer:Buffer.from('cropped-avatar')}),
    createDancerAvatarReview:async(_admin,input)=>{
      Object.assign(record,{id:'record',user_id:input.userId,upload_context:'profile_avatar',temporary_storage_path:input.temporaryStoragePath,
        decision:'review',status:'moderating',updated_at:version});
      return {id:record.id,updated_at:version};
    },
    analyzeDancerVisualMedia:async()=>{events.push("content-check");throw new Error("Unexpected automated review");},
    safeErrorMetadata:()=>({code:'synthetic'}),isAvatarFaceRequiredError:()=>false,
    uploadResponsiveImage:async()=>{
      events.push("prepare-display");
      if (displayFailure) throw transportError;
      if (concurrentDecision) Object.assign(record,{decision:concurrentDecision,status:concurrentDecision,updated_at:'2020-01-02T00:00:00Z'});
      return {storagePath:'owner/profile/public.jpg'};},
  };
  const exports={};
  vm.runInNewContext(ts.transpileModule(source,{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
  }).outputText,{exports,require:()=>deps,Buffer,Blob,Date,Error,setTimeout,clearTimeout,
    console:{log(){},warn(){},error(){},info(){}},
  });
  return {record,files,events,transportError,get rpcVersion(){return rpcVersion;},
    run:()=>retry?exports.processImageModerationRetryRecord(client,{...record})
      :exports.moderateAndStoreDancerPhoto(client,client,{file:new Blob(['synthetic']),userId:'owner',idempotencyKey:'synthetic',deferModeration:defer}),
  };
}

for (const avatar of [false,true]) for (const retry of [false,true]) {
  const context = (avatar ? "avatar" : "gallery") + (retry ? " retry" : " upload");
  test(context+" stages both copies for human approval without publishing",async()=>{
    const s=scenario({avatar,retry});
    const result=await s.run();
    assert.equal(result.decision,"pending_review");
    assert.equal(s.record.decision,"review");
    assert.equal(s.record.status,"pending_review");
    assert.deepEqual([...s.record.reason_codes],["human_review_required"]);
    assert.equal(s.record.category_flags.file_checks_passed,true);
    assert.equal(s.record.category_flags.publication_prepared,true);
    assert.equal(s.record.error_code,null);
    assert.equal(s.record.locked_at,null);
    assert.equal(s.events.includes("content-check"),false);
    assert.equal(s.rpcVersion,undefined);
    assert.ok(s.files.has(s.record.temporary_storage_path));
    assert.equal(s.files.size,1);
    assert.match(result.message,/club review, then MyDancr approval/);
  });
  for (const failure of ["display","review"]) test(context+" retains the original after "+failure+" staging fails",async()=>{
    const s=scenario({avatar,retry,displayFailure:failure==="display", uploadBucket:"dancr-image-moderation-review",
      uploadFailure:failure==="review"?"before":""});
    if (retry) await s.run();
    else await assert.rejects(s.run());
    assert.notEqual(s.record.status,"pending_review");
    assert.ok(s.files.has(s.record.temporary_storage_path));
    assert.equal(s.events.some(e=>e.startsWith("remove:")),false);
    assert.equal(s.rpcVersion,undefined);
  });
  for(const concurrentDecision of ["approved","rejected"])test(context+" cannot overwrite a concurrent "+concurrentDecision+" decision",async()=>{
    const s=scenario({avatar,retry,concurrentDecision});
    await assert.rejects(s.run());
    assert.equal(s.record.status,concurrentDecision);
    assert.equal(s.events.some(e=>e.startsWith("remove:")),false);
  });
}
for(const stateResponseLoss of ['before','after']){
  test('private sources survive pending-review response loss '+stateResponseLoss+' commit',async()=>{
    const s=scenario({stateResponseLoss});
    await assert.rejects(s.run(),error=>error===s.transportError);
    assert.equal(s.files.size,2);
    assert.ok(s.files.has(s.record.temporary_storage_path));
    assert.equal(s.events.some(e=>e.startsWith('remove:')),false);
  });
}
for (const avatar of [false,true]) for (const replayStatus of ['pending_review','completed','moderating','moderation_retry','moderation_error']) {
  test((avatar?'avatar':'gallery')+' duplicate upload preserves '+replayStatus+' outcome in the admin queue',async()=>{
    const s=scenario({avatar,replayStatus});const result=await s.run();
    assert.equal(result.decision,['pending_review','completed'].includes(replayStatus)?'pending_review':replayStatus);
    assert.doesNotMatch(result.message,/awaiting|manual review/i);
    assert.equal(s.events.length,0);
  });
}
for (const avatar of [false, true]) test(`${avatar ? 'avatar' : 'gallery'} deferred upload is pending until the worker prepares it`, async () => {
  const s = scenario({avatar, defer:true});
  const result = await s.run();
  assert.equal(result.decision, 'moderating');
  assert.equal(result.photo.reviewStatus, 'pending');
  assert.equal(s.record.decision, 'review');
  assert.equal(s.events.includes('content-check'), false);
  assert.equal(s.events.includes('prepare-display'), false);
  assert.ok(s.files.has(s.record.temporary_storage_path));
});

const tempBucket='dancr-image-moderation-temp';
for(const receiptKind of ['null','undefined','empty','array','boolean','foreignPath','foreignBucket'])test('private upload retains source on '+receiptKind+' acknowledgment',async()=>{
  const s=scenario({uploadBucket:tempBucket,receiptKind});await assert.rejects(s.run());
  assert.equal(s.events.some(e=>e.startsWith('remove:')),false);
  assert.equal(s.record.id,undefined);assert.equal(s.files.size,1);
});
for(const uploadFailure of ['before','after','throw'])test('private upload retains available source on '+uploadFailure+' failure',async()=>{
  const s=scenario({uploadBucket:tempBucket,uploadFailure});await assert.rejects(s.run(),error=>error===s.transportError);
  assert.equal(s.events.some(e=>e.startsWith('remove:')),false);
  assert.equal(s.record.id,undefined);assert.equal(s.files.size,uploadFailure==='before'?0:1);
});
for(const receiptKind of ['legacy','valid'])test('private upload accepts exact '+receiptKind+' receipt before completing moderation',async()=>{
  const s=scenario({uploadBucket:tempBucket,receiptKind}),result=await s.run();
  assert.equal(result.decision,'pending_review');assert.equal(s.files.size,1);
  assert.ok(s.events.indexOf('upload:'+tempBucket)<s.events.indexOf('state:pending_review'));
  assert.ok(s.events.indexOf('state:pending_review')<s.events.indexOf('remove:'+tempBucket));
});
