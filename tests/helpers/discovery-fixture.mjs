import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {createHash,createHmac,randomUUID} from 'node:crypto';
import {DANCER_PLACEMENT_PERIOD,DANCER_SCORE_VERSION} from '../../src/lib/dancr/venue-dancer-scores.ts';

export const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
export class PublicApiError extends Error {constructor(code,message,status){super(message);this.code=code;this.status=status;}}
export class PublicRequestRateLimitError extends Error {retryAfterSeconds=60;}
export function compile(file,deps={}) {
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
  {exports,Date,Map,Set,URL,Request,Response,TextDecoder,Uint8Array,setTimeout,clearTimeout,performance,process:{env:{}},
   require:name=>{assert.ok(name in deps,'unmocked dependency '+name);return deps[name];}});
 return exports;
}
export const ranking=compile('src/lib/dancr/discovery-ranking.ts');
export const publication=video=>({
 id:video.id,dancer_id:video.dancerId,duration_seconds:video.duration,status:'approved',
 published_at:video.freshAt || '2025-01-01T00:00:00.000Z',expires_at:null,
 'dancer_profiles.status':'approved','dancer_profiles.verification_status':'approved',
 'dancer_profiles.is_public':true,'dancer_profiles.disabled_at':null,
});
export const row=(n,extra={})=>({id:id(n),dancerId:id(n),city:'Vegas',venueId:null,cardEligible:true,availableUntil:null,nextShiftAt:null,nextShiftEndsAt:null,freshAt:null,duration:20,
 buckets:Array.from({length:3},()=>({impressions:0,actions:0,engaged:0,completed:0})),...extra});
export function fixture(candidates=[row(1),row(2)]) {
 const data={discovery_sessions:[],discovery_events:[],follows:[],venue_follows:[],dancer_profiles:[],mydancr_tv_videos:[]},calls=[];
 const scoreReads=[];
 let blocked=false;
 const admin={auth:{getUser:async token=>({data:{user:token==='valid'?{id:id(99)}:null},error:token==='valid'?null:new Error('expired')})},
  rpc:async(name,args)=>{calls.push([name,args]);
   if (['get_public_directory_candidates','get_public_tv_ranking_candidates'].includes(name)) return {data:structuredClone(candidates.filter(row=>(!args.p_after || row.id>args.p_after) && (!args.p_city || row.city===args.p_city) && (!args.p_venue || row.venueId===args.p_venue)).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,1000)),error:null};
   return {data:name==='get_discovery_candidates'?structuredClone(candidates.filter(row=>!args.p_dancer_ids || args.p_dancer_ids.includes(row.dancerId))):null,error:null};},
  from(table) {
   const filters=[];let mutation=null,payload=null,options=null,single=false,limit=Infinity,order=null;
   const execute=()=>{
    const all=data[table] || [];
    let rows=all.filter(row=>filters.every(fn=>fn(row)));
    if(mutation==='delete'){data[table]=all.filter(row=>!rows.includes(row));return {data:null,error:null};}
    if(mutation==='upsert'){
     const keys=options.onConflict.split(',');
     const found=all.find(row=>keys.every(key=>row[key]===payload[key]));
     if(!found)all.push({id:randomUUID(),occurred_at:new Date().toISOString(),...structuredClone(payload)});
     return {data:single && !found ? structuredClone(all.at(-1)) : null,error:null};
    }
    if(order)rows.sort((a,b)=>String(a[order[0]]).localeCompare(String(b[order[0]]))*(order[1]?.ascending===false?-1:1));
    rows=rows.slice(0,limit);return {data:structuredClone(single?rows[0]||null:rows),error:null};
   };
   const query={select(){return query;},eq(k,v){filters.push(row=>row[k]===v);return query;},in(k,v){filters.push(row=>v.includes(row[k]));return query;},
    is(k,v){return query.eq(k,v);},
    or(condition){
     const prefix='expires_at.is.null,expires_at.gt.';
     assert.ok(condition.startsWith(prefix));
     filters.push(row=>row.expires_at===null || row.expires_at>condition.slice(prefix.length));return query;
    },
    like(k,v){assert.match(v,/^[a-f0-9-]{36}:%$/);filters.push(row=>row[k].startsWith(v.slice(0,-1)));return query;},
    gt(k,v){filters.push(row=>row[k]>v);return query;},gte(k,v){filters.push(row=>row[k]>=v);return query;},lte(k,v){filters.push(row=>row[k]<=v);return query;},
    limit(n){limit=n;return query;},order(...args){order=args;return query;},maybeSingle(){single=true;return query;},single(){single=true;return query;},
    delete(){mutation='delete';return query;},upsert(value,opts){mutation='upsert';payload=value;options=opts;return query;},
    then(resolve,reject){return Promise.resolve().then(execute).then(resolve,reject);}};
   return query;
  }};
 const limiter={PublicRequestRateLimitError,enforcePublicRequestRateLimit:async()=>{if(blocked)throw new PublicRequestRateLimitError();}};
 const service=compile('src/lib/dancr/discovery-service.ts',{'server-only':{},'node:crypto':{createHash,createHmac},
  '../server-env':{getServerEnv:()=> 'synthetic-test-secret'},'../supabase/request':{getBearerToken:req=>req.headers.get('authorization')?.replace('Bearer ','')||null},
  '../api-error-policy':{PublicApiError},'./performance-placement':{PLACEMENT_VERSION:`performance-${DANCER_SCORE_VERSION}-${DANCER_PLACEMENT_PERIOD}`,
   getPerformancePlacementScores:async(_admin,rows)=>{
    scoreReads.push(rows.map(row=>row.dancerId));
    return rows.map(row=>candidates.find(c=>c.dancerId===row.dancerId)?.performanceScore ?? null);
   },
   orderByPerformance:async(_admin,rows)=>[...rows].sort((a,b)=>(candidates.find(c=>c.dancerId===b.id)?.performanceScore ?? -1)-(candidates.find(c=>c.dancerId===a.id)?.performanceScore ?? -1)||a.id.localeCompare(b.id))},
  './directory-candidates':compile('src/lib/dancr/directory-candidates.ts',{'./markets':{isAllMyDancrCities:city=>city==='All cities'}}),
  './discovery-ranking':ranking,'./markets':{isAllMyDancrCities:city=>city==='All cities'},'./public-request-rate-limit':limiter});
 const request=(viewer=id(50),visit=id(51),token='')=>new Request('https://example.test',{headers:{'x-discovery-session':viewer,'x-discovery-visit':visit,...(token?{authorization:'Bearer '+token}:{})}});
 return {admin,data,calls,scoreReads,service,limiter,request,block:()=>{blocked=true;}};
}
