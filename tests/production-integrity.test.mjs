import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { profileTimeZone } from "../src/lib/dancr/markets.ts";
import { profileViewsSince } from "../src/lib/dancr/schedule.ts";
import { collectionPages } from "../src/lib/dancr/collection-pages.ts";

const home = readFileSync("outputs/index.html", "utf8");
function shell(...names) {
  return names.map(name => {
    const source = home.match(new RegExp("    (?:async )?function " + name + "\\([\\s\\S]*?\\n    }"));
    assert.ok(source, name);
    return source[0];
  }).join("\n");
}

test("identical names cannot conflate venues, followed dancers or shifts", () => {
  const dancers = ["a","b"].map(id => ({ id, name: "Alex", shiftId: "shift-" + id }));
  const venues = ["a","b"].map(id => ({ id, name: "Club" }));
  const ctx = vm.createContext({
    markets: { city: { dancers, venues } }, discoveryMarket: () => ({ dancers, venues }),
    followedDancerIds: new Set(), followedByCity: {}, isApprovedPublicProfile: () => true,
    clearLiveProfileActionCollections() {}, disableProfileNotifications() {}, syncOpenProfileFollowButton() {},
  });
  vm.runInContext(shell("savedIdentity","findDirectoryProfile","findProfileBySavedDancer","findVenueBySavedVenue",
    "findProfileBySavedShift","applyLiveProfileActions","setProfileFollowed","isFollowingProfile"),ctx);
  for (const rows of [dancers, dancers.slice().reverse()]) {
    assert.equal(ctx.findDirectoryProfile(rows, "Alex"), null);
    assert.equal(ctx.findDirectoryProfile(rows, "b").id, "b");
  }
  ctx.applyLiveProfileActions({ follows: [{dancerId:"b"}] });
  assert.deepEqual([...ctx.followedDancerIds], ["b"]);
  assert.equal(ctx.isFollowingProfile("city", "a"), false);
  assert.equal(ctx.findVenueBySavedVenue({city:"city", name:"Club"}),null);
  assert.equal(ctx.findVenueBySavedVenue({city:"city", name:"Club", id:"b"}).venue.id,"b");
  assert.equal(ctx.findProfileBySavedShift({shiftId:"expired",shift:{dancer:{city:"city",id:"b"}}}),null);
});

test("an older Going read cannot undo a confirmed write or move it to another shift", async () => {
  const profile = {id:"b", name:"Alex", scheduled:true, shiftId:"shift-b"};
  const button = { dataset:{profile:"b",shiftId:profile.shiftId}, classList:{toggle(){}},
    setAttribute(k,v){ this[k]=v; }, getAttribute(k){ return this[k]; } };
  const calls=[];
  const read = Promise.withResolvers();
  const ctx=vm.createContext({
    authSession:null,window:{location:{protocol:"https:"}},document:{getElementById:()=>null},
    goingReads:new Map(),goingWrites:new Map(),customerSavedStateVersion:0,goingTonightSavedByProfile:{},goingTonightByProfile:{},
    citySelect:{value:"city"},findProfile:id=>id==="b"?profile:null,fetchJsonWithTimeout:()=>read.promise,
    postOptionalAuthJson:async (_,body)=>{calls.push(body.shiftId);return {going:true,goingCount:1};},
    profileActionButtonMarkup(){},tonightInterestCount:()=>0,syncHomeFeedActionButtons(){},recordLiveEvent(){},showToast(){},
  });
  vm.runInContext(shell("refreshProfileGoingState","saveProfileGoing"),ctx);
  const pending = ctx.refreshProfileGoingState(profile);
  await ctx.saveProfileGoing(button);
  read.resolve({response:{ok:true},data:{going:false,goingCount:0}});
  await pending;
  assert.equal(ctx.goingTonightSavedByProfile["shift-b"],true);
  assert.equal(profile.goingCount,1);
  profile.shiftId="next";
  await ctx.saveProfileGoing(button);
  assert.deepEqual(calls,["shift-b"]);
});

test("deadlines cover stalled JSON and a broken response cannot confirm an account change", async () => {
  const ctx=vm.createContext({AbortController,window:{setTimeout,clearTimeout},
    fetch: async (_, {signal}) => ({ok:true,json:()=>new Promise((_,reject)=>{
      signal.addEventListener("abort",()=>reject(signal.reason));
    })}),
  });
  vm.runInContext(shell("fetchWithTimeout","fetchJsonWithTimeout"),ctx);
  await assert.rejects(ctx.fetchJsonWithTimeout("/",{},10),{code:"request_timeout"});
  ctx.fetch=async()=>new Response("invalid");
  await assert.rejects(ctx.fetchJsonWithTimeout("/",{}), /confirm/);
  let finalized = false, rolledBack = false;
  Object.assign(ctx,{authSession:{accessToken:"token",account:{id:"me"}},logoutAccount(){},showToast(){},
    patchAuthenticatedJson:async()=>({ok:true}),deleteAuthenticatedJson:async()=>({ok:true,account:{id:"other",accountState:"deleted"}}),
    syncApprovedProfileSubmitState(){},markPublicDiscoveryForRefresh(){},finalizeDeletedAccount(){finalized=true;}});
  vm.runInContext(shell("saveLiveAccountState","deleteLiveAccount"),ctx);
  await ctx.saveLiveAccountState("customer","disabled",{},()=>{rolledBack=true;});
  assert.equal(rolledBack,true);
  assert.equal(await ctx.deleteLiveAccount("customer"),false);
  assert.equal(finalized,false);
});

test("support keeps failed drafts and edits during a send", async () => {
  const field={value:"draft"};
  const ctx=vm.createContext({authSession:{account:{id:"staff"}},CSS:{escape:x=>x},document:{querySelector:()=>field},
    isAdminSession:()=>true,pendingAdminSupportAttempt:null,liveAdminSupportThreads:[],showToast(){},renderAdminSupportInbox(){},
    postAuthenticatedJson:async()=>{throw Error("offline");}});
  vm.runInContext(shell("handleSupportActionClick","sendAdminSupportReply"),ctx);
  const send=()=>ctx.handleSupportActionClick({target:{closest:()=>({dataset:{supportThread:"id",supportAction:"admin-reply"}})}});
  send(); await new Promise(resolve=>setImmediate(resolve));
  assert.equal(field.value,"draft");
  ctx.postAuthenticatedJson=async()=>({ok:true,thread:{id:"id"}});
  send(); field.value="edited"; await new Promise(resolve=>setImmediate(resolve));
  assert.equal(field.value,"edited");
  send(); await new Promise(resolve=>setImmediate(resolve)); assert.equal(field.value,"");
});

test("today follows each dancer's market across midnight and daylight saving", () => {
  const now = new Date("2026-03-09T06:30:00Z");
  assert.equal(profileViewsSince(profileTimeZone("Miami"),now),"2026-03-09T04:00:00.000Z");
  assert.equal(profileViewsSince(profileTimeZone("Las Vegas"),now),"2026-03-08T08:00:00.000Z");
  assert.equal(profileViewsSince(profileTimeZone("Atlanta"),new Date("2026-11-01T06:30:00Z")),"2026-11-01T04:00:00.000Z");
});

test("a server-side cap cannot truncate a saved list and later failures propagate", async () => {
  const values=Array.from({length:205},(_,i)=>i);
  const result=await collectionPages(async (from,to,options)=>({
    data:values.slice(from,Math.min(to+1,from+43)),count:options.count?values.length:null,error:null,
  }));
  assert.deepEqual(result,values);
  await assert.rejects(collectionPages(async from=>({data:from?[]:[1],count:2,error:null})), /changed while loading/);
  await assert.rejects(collectionPages(async from=>({data:[1],count:2,error:from?Error("offline"):null})), /offline/);
});

test("Stripe updates reread the provider and a concurrent newer subscription wins", async () => {
  const source=readFileSync("src/lib/dancr/payments.ts","utf8");
  const exports={}, attempts=[];
  const stored={stripe_subscription_id:"old",updated_at:"first",status:"active"};
  const getStripe=()=>({subscriptions:{retrieve:async id=>({
    id,created:id==="old"?1:2,customer:"customer",metadata:{dancerId:"dancer"},items:{data:[]},status:"past_due",
  })}});
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,
    {exports,require:name=>{assert.equal(name,"../stripe");return {getStripe};}});
  const client={from(){let update;const filters={};return {
    select(){return this;},eq(key,value){filters[key]=value;return this;},update(value){update=value;return this;},
    async maybeSingle(){
      if(!update)return {data:{...stored}};
      attempts.push(update);
      assert.equal(filters.updated_at,"first");
      assert.equal(filters.stripe_subscription_id,"old");
      stored.stripe_subscription_id="new";
      return {data:null};
    },
  };}};
  await exports.syncStripeSubscription(client,{id:"old",metadata:{dancerId:"dancer"},status:"active"});
  assert.equal(attempts.length,1);
  assert.equal(attempts[0].status,"past_due");
  assert.equal(stored.stripe_subscription_id,"new");
});
