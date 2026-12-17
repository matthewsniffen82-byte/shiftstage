import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function functions(file, names, deps = {}) {
  const source = ts.createSourceFile(file, readFileSync("src/lib/dancr/"+file+".ts","utf8"), ts.ScriptTarget.Latest, true);
  const code = source.statements.filter(node=>ts.isFunctionDeclaration(node) && names.includes(node.name?.text))
    .map(node=>node.getText(source)).join("\n");
  const context = vm.createContext({exports:{}, console:{warn(){}}, ...deps});
  vm.runInContext(ts.transpileModule(code, {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,context);
  return context.exports;
}
const uuid = i => "12345678-1234-4567-8234-" + String(i).padStart(12,"0");
const stamp = "2026-12-01T03:00:00.123456+00:00";
function table(rows) {
  return { from(){
    let data=[...rows], start=0, end=Infinity;
    const chain = {
      select(){return chain}, order(){return chain}, not(){return chain}, lt(){return chain},
      eq(k,v){data=data.filter(row=>row[k]===v);return chain},
      is(k,v){return chain.eq(k,v)}, neq(k,v){data=data.filter(row=>row[k]!==v);return chain},
      or(expr){
        if(expr.includes("club_deal_id.gt.")) data=data.filter(row=>row.club_deal_id>expr.match(/club_deal_id.gt.([0-9a-f-]+)/)[1]);
        else if(expr.startsWith("submitted_at.gt.")) data=data.filter(row=>row.id>expr.match(/id.gt.([0-9a-f-]+)/)[1]);
        else if(expr.startsWith("created_at.lt.")) {
          assert.ok(expr.includes(stamp));
          const id=expr.match(/id.lt.([0-9a-f-]+)/)[1];
          data=data.filter(row=>row.id<id);
        }
        return chain;
      },
      range(first,last){start=first;end=last+1;return chain}, limit(n){end=n;return chain},
      then(resolve){resolve({data:data.slice(start,end),count:data.length})},
    };
    return chain;
  }};
}

test("251 tied club submissions remain available, including after approval", async()=>{
  const {getAdminVenueSignupRequests:read}=functions("venue-signup-requests",["getAdminVenueSignupRequests","mapVenueSignupRequest","agentAccountLabel"],{REQUEST_COLUMNS:"id"});
  const rows=Array.from({length:251},(_,i)=>({id:uuid(i),submitted_at:stamp,admin_archived_at:null,status:"pending"}));
  const db=table(rows);
  const first=await read(db);
  assert.equal(new Set(first.map(r=>r.id)).size,251);
  rows[0].status="approved";
  assert.equal((await read(db)).at(-1).id,uuid(250));
});

test("saved deals page past an unavailable recent club and include older bookmarks",async()=>{
  const {getCustomerSavedClubDeals:read}=functions("customer",["getCustomerSavedClubDeals","single"],{toVenueSummary:(_,venue)=>venue});
  for(const n of [21,101]){
    const rows=Array.from({length:n},(_,i)=>({customer_id:"guest",club_deal_id:uuid(i),created_at:stamp,
      club_deals:{id:uuid(i),venues:i===0?null:{id:uuid(i)}}}));
    const results=await read(table(rows),"guest");
    assert.equal(results.length,n-1);
    assert.equal(results.at(-1).dealId,uuid(n-1));
  }
});

test("inbox cursor preserves timestamp ties and counts older unread rows, excluding muted categories",async()=>{
  const {getUserNotifications:read}=functions("notifications",["getUserNotifications"],{notificationIconName:()=>"bell",PublicApiError:Error});
  for(const n of [51,101]){
    const rows=Array.from({length:n},(_,i)=>({recipient_id:"guest",created_at:stamp,id:uuid(n-i),read_at:i===n-1?null:stamp}));
    const db=table([...rows,{recipient_id:"guest",created_at:stamp,id:uuid(0),read_at:null,muted:true}]);
    const info={role:"venue",cursor:null};
    const all=[];
    do {
      all.push(...await read(db,"guest",false,row=>!row.muted,undefined,info));
      info.cursor=info.nextCursor;
    } while(info.cursor);
    assert.equal(info.unreadCount,1);
    assert.deepEqual(all.map(row=>row.id),rows.map(row=>row.id));
    const exact={role:"customer",cursor:null};
    await read(table(rows),"guest",false,undefined,undefined,exact);
    assert.equal(exact.unreadCount,1);
    assert.equal((await read(db,"guest",false,undefined,uuid(1)))[0].id,uuid(1));
    await assert.rejects(read(db,"guest",false,undefined,undefined,{cursor:"invalid"}));
  }
});

test("an expired shift failure leaves other summaries and later batches eligible",async()=>{
  const rows=Array.from({length:101},(_,id)=>({status:"posted",id,checked_out_at:stamp}));
  const done=new Set();
  const {reconcileExpiredDancerShifts:run}=functions("shift-lifecycle",["reconcileExpiredDancerShifts"],{
    async completeClosedShiftSummary(_,shift){
      if (shift.id===1) throw new Error("isolated failure");
      assert.ok(!done.has(shift.id));done.add(shift.id);
      return shift;
    },
  });
  assert.equal((await run(table(rows),undefined,100)).length,99);
  assert.equal((await run(table(rows.filter(r=>!done.has(r.id))),undefined,100)).length,1);
  assert.equal(done.size,100);
});

test("a rejected guest email retries with the same key, clears the address on success and honors the lease",async()=>{
  const calls=[], patches=[];
  const job={job_key:"visit/ride/digest",kind:"receipt",attempts:1,lease:uuid(1),payload:{email:"guest@example.invalid",kind:"ride",venueId:"club"}};
  const {drainSiteDelivery:run}=functions("site-delivery",["drainSiteDelivery","processJob"],{
    async deliverGuestReceipt(_,key){calls.push(key);if(calls.length===1)throw new Error("provider timeout")},
  });
  const db={
    async rpc(){return {data:calls.length<2?[{...job,attempts:calls.length+1,lease:uuid(calls.length+1)}]:[]}},
    from(){return {update(patch,options){assert.equal(options.count,"exact");this.count=1;patches.push(patch);return this},eq(k,v){assert.equal(v,k==="lease"?uuid(calls.length):job.job_key);return this}}},
  };
  assert.deepEqual({...await run(db)},{finished:1,retries:1,failed:0});
  assert.deepEqual(calls,[job.job_key,job.job_key]);
  assert.ok(Date.parse(patches[0].ready_at)>Date.now());
  assert.equal(JSON.stringify(patches[1].payload),"{}");
  assert.equal(patches[1].failed,false);
});

test("a lost delivery lease fails the batch only after sibling receipts settle", async () => {
  const { drainSiteDelivery: run } = functions("site-delivery", ["drainSiteDelivery", "processJob"], {
    async deliverGuestReceipt() {},
  });
  const jobs = ["old", "current"].map((job_key, i) => ({
    job_key, kind: "receipt", attempts: 1, lease: uuid(i), payload: { kind: "guest_list", venueId: "club" },
  }));
  const sibling = Promise.withResolvers();
  let claimed = false, done = false;
  const db = {
    async rpc() { if (claimed) return { data: [] }; claimed = true; return { data: jobs }; },
    from() {
      let key;
      return {
        update() { return this; },
        eq(column, value) {
          if (column === "job_key") { key = value; return this; }
          assert.equal(column, "lease");
          return key === "old" ? { count: 0, error: null } : sibling.promise;
        },
      };
    },
  };
  const pending = run(db).finally(() => { done = true; });
  const failed = assert.rejects(pending, /lease/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(done, false);
  sibling.resolve({ count: 1, error: null });
  await failed;
});

test("a tap acknowledgement queues each event without starting providers",async()=>{
  const notices=[];
  const db={from(name){assert.equal(name,"site_delivery_jobs");
    return {async upsert(row,options){notices.push(row.job_key);assert.equal(options.ignoreDuplicates,true);return {}}}}};
  const api=functions("customer-follow-notifications",["broadcastFollowedDancerWorkingNow","broadcastFollowedClubRosterAddition"]);
  await api.broadcastFollowedDancerWorkingNow(db,{eventId:"shift",fromTap:true});
  await api.broadcastFollowedClubRosterAddition(db,{eventId:"join",fromTap:true});
  assert.deepEqual(notices,["shift/shift","roster/join"]);
});

test("two channels are independent, and a withdrawn follow prevents a delayed delivery",async()=>{
  const sent=[];
  const {drainSiteDelivery:run}=functions("site-delivery",["drainSiteDelivery","processJob"],{
    activeShift:async()=>({}),
    async deliverNotificationRows(_,rows,options){
      sent.push([rows[0].deliveryId,options.email,options.push]);
      if (options.email) throw Error("temporary");
    },
  });
  const jobs=["email","push"].map((kind,i)=>({kind,job_key:kind+"/n",payload:{id:"n"},attempts:1,lease:uuid(i)}));
  let following=true, claimed=false;
  const db={async rpc(){if(claimed)return {data:[]};claimed=true;return {data:jobs}},
    from(name){return {select(){return this},eq(){return this},update(_,options){assert.equal(options.count,"exact");this.count=1;return this},async maybeSingle(){
      if(name==="notifications")return {data:{id:"n",recipient_id:"guest",payload:{shiftId:"s",kind:"followed_dancer_working_now",dancerId:"d"}}};
      assert.equal(name,"follows");return {data:following?{}:null};
    }}}};
  assert.deepEqual({...await run(db)},{finished:1,retries:1,failed:0});
  assert.deepEqual(sent,[["n",true,false],["n",false,true]]);
  claimed=false;following=false;
  assert.equal((await run(db)).finished,2);
  assert.equal(sent.length,2);
});
