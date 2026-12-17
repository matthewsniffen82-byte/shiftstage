import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { virtualServerJob } from './helpers/virtual-server-job.mjs';
import * as serverJob from '../src/lib/server-job.ts';

const compile = path => ts.transpileModule(readFileSync(new URL('../'+path,import.meta.url),'utf8'), {
  compilerOptions: { target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS },
}).outputText;
function fixture({ email=true,push=true,failPush=false,receipt=true,deadline,backlog,emptyClaims=0,clock,failAll=false }={}) {
  const calls=[],deliveries=[],warnings=[],service={}; let claimed=false;
  vm.runInNewContext(compile('src/lib/dancr/dancer-table-request-alerts.ts'), {
    exports:service, performance:clock?.performance??performance, console:{warn:(...args)=>warnings.push(args)}, process:{env:email?{RESEND_API_KEY:'synthetic',EMAIL_FROM:'synthetic@example.invalid'}:{}},
    require:name=>({
      'server-only':{}, '../server-job':clock?.api??serverJob,
      './customer-notification-delivery':{notificationPushDelivery:()=>({pushAvailable:push})},
      './notification-delivery':{deliverNotificationRows:async(_client,rows,options)=>{
        deliveries.push({rows,options});
        if(clock) await clock.delay(18000);
        if(failAll || (failPush&&options.push)) throw Error('push failed');
        return {email:Number(options.email),push:Number(options.push)};
      }},
    }[name]),
  });
  const client={from(table){
    assert.equal(table,'dancer_table_request_deliveries');
    const q={select(){return q;},in(){return q;},or(){return q;},order(){return q;},
      async limit(n){assert.equal(n,1);return {data:backlog?.slice(0,n)??[]};}};
    return q;
  },rpc:async(name,args)=>{
    calls.push({name,args});
    if(clock) await clock.delay(3000);
    if(name==='claim_dancer_table_request_alerts') {
      if (emptyClaims-- > 0) return { data: [] };
      if (backlog) return {data:backlog.splice(0,args.p_limit),error:null};
      const jobs=claimed?[]:args.p_channels.map(channel=>({id:channel+'-job',lease_id:'lease',recipient_id:'dancer-user',channel,table_label:'Table 12',venue_name:'Echo House'}));
      claimed=true; return {data:jobs,error:null};
    }
    return {data:receipt,error:null};
  }};
  return {calls,deliveries,warnings,run:(event,requestId='request-id')=>service.deliverDancerTableRequestAlerts(client,requestId,{deadline,event})};
}
test('cancellation only emails the dancer and the scheduled worker can retry it',async()=>{
  const f=fixture();
  assert.equal((await f.run('cancelled')).sent,1);
  const [{rows,options}]=f.deliveries;
  assert.equal(options.email,true);assert.equal(options.push,false);
  assert.equal(rows[0].title,'Table request cancelled');
  assert.match(rows[0].body,/Table 12 at Echo House cancelled/);
  assert.equal(rows[0].deliveryId,'cancellation_email-job');
  const cron=fixture({push:false}); await cron.run(undefined,null);
  assert.deepEqual([...cron.calls[0].args.p_channels],['email','cancellation_email']);
  assert.equal((await fixture({email:false}).run('cancelled')).sent,0);
});
test('email works without push and includes the requested dancer, table number and club',async()=>{
  const f=fixture({push:false}); assert.equal((await f.run()).sent,1);
  const {rows,options}=f.deliveries[0]; assert.equal(options.email,true); assert.equal(options.push,false);
  assert.equal(rows[0].recipient_id,'dancer-user'); assert.equal(rows[0].deliveryId,'email-job');
  assert.match(rows[0].body,/Table 12 at Echo House requested you/); assert.equal(rows[0].payload.kind,'dancer_table_request');
});
test('push failure retries only push and acknowledges the successful email',async()=>{
  const f=fixture({failPush:true}),counts=await f.run(); assert.equal(counts.sent,1); assert.equal(counts.retry,1);
  const receipts=f.calls.filter(call=>call.name==='finish_dancer_table_request_alert');
  assert.equal(receipts.find(call=>call.args.p_id==='email-job').args.p_outcome,'sent');
  assert.equal(receipts.find(call=>call.args.p_id==='push-job').args.p_outcome,'retry');
});
for(const options of [{email:false,push:false},{deadline:performance.now()+1000}])test('unavailable channels or short budget leave jobs unclaimed',async()=>{
  const f=fixture(options); await f.run(); assert.equal(f.calls.length,0);
});
test('receipt failure settles every claimed channel then reports failure',async()=>{
  const f=fixture({receipt:false}); await assert.rejects(f.run(),/acknowledgement/);
  assert.equal(f.calls.filter(call=>call.name==='finish_dancer_table_request_alert').length,2);
});
test('staff failure does not block dancer delivery, and the shared worker reports failure for retry',async()=>{
  const service={},calls=[];
  vm.runInNewContext(compile('src/lib/dancr/internal-request-alerts.ts'),{exports:service,require:name=>({
    'server-only':{},
    './internal-request-push':{deliverInternalRequestPush:async()=>{calls.push('staff');throw Error('staff failure');}},
    './internal-request-email':{deliverInternalRequestEmail:async()=>{calls.push('staff-email');return {configured:true,sent:1,skipped:0,retry:0};}},
    './dancer-table-request-alerts':{deliverDancerTableRequestAlerts:async()=>{await Promise.resolve();calls.push('dancer');return {configured:true,sent:1,skipped:0,retry:0};}},
  }[name])});
  await assert.rejects(service.deliverInternalRequestAlerts({}),/staff failure/);
  assert.deepEqual(calls,['staff','staff-email','dancer']);
});

function queuedAlerts(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: "job-" + i, lease_id: "lease-" + i, recipient_id: "user-" + Math.floor(i / 2),
    channel: i % 2 ? "push" : "email", venue_name: "Test club", table_label: "Test table",
  }));
}

test("scheduled recovery drains a burst of 84 two-channel requests in bounded batches", async () => {
  const backlog = queuedAlerts(168);
  const f = fixture({ backlog });
  assert.equal((await f.run(undefined, null)).sent, 96);
  assert.equal(backlog.length, 72);
  assert.equal(f.warnings[0][0], "DANCER_ALERT_RECOVERY_LIMIT");
  assert.equal((await f.run(undefined, null)).sent, 72);
  assert.equal((await f.run(undefined, null)).sent, 0);
  assert.equal(f.deliveries.length, 168);
  assert.equal(new Set(f.deliveries.map(d => d.rows[0].deliveryId)).size, 168);
  const claims = f.calls.filter(c => c.name === "claim_dancer_table_request_alerts");
  assert.ok(claims.every(c => c.args.p_limit === 4 && c.args.p_request_id === null));
  const receipts = f.calls.filter(c => c.name === "finish_dancer_table_request_alert");
  assert.equal(receipts.length, 168);
  assert.ok(receipts.every(c => c.args.p_lease_id === c.args.p_id.replace("job", "lease")));
});

test("immediate delivery stays request-scoped and does not run the recovery loop", async () => {
  const f = fixture({ backlog: queuedAlerts(2) });
  await f.run();
  const claims = f.calls.filter(c => c.name === "claim_dancer_table_request_alerts");
  assert.equal(claims.length, 1);
  assert.equal(claims[0].args.p_request_id, "request-id");
});

test("an expired batch does not strand live requests behind it", async () => {
  const f = fixture({ backlog: queuedAlerts(4), emptyClaims: 1 });
  assert.equal((await f.run(undefined, null)).sent, 4);
  assert.equal(f.deliveries.length, 4);
});

test("a locked queue head stops recovery without spinning or dispatching", async () => {
  const f = fixture({ backlog: queuedAlerts(4), emptyClaims: 100 });
  assert.equal((await f.run(undefined, null)).sent, 0);
  assert.equal(f.calls.length, 2);
  assert.equal(f.deliveries.length, 0);
});

test("slow provider and receipt leave the next wave unclaimed", async () => {
  const clock = virtualServerJob();
  const backlog = queuedAlerts(16);
  const f = fixture({ backlog, clock });
  const result = await clock.run(() => f.run(undefined, null));
  assert.equal(result.sent, 4);
  assert.equal(backlog.length, 12);
  assert.equal(f.calls.filter(call => call.name === "finish_dancer_table_request_alert").length, 4);
  assert.equal(f.warnings.at(-1)[0], "DANCER_ALERT_RECOVERY_LIMIT");
});

test("a sustained provider outage records retries before stopping the scheduled burst", async () => {
  const backlog = queuedAlerts(168);
  const f = fixture({ backlog, failAll: true });
  assert.equal((await f.run(undefined, null)).retry, 12);
  assert.equal(backlog.length, 156);
  assert.equal(f.warnings.at(-1)[0], "DANCER_ALERT_DELIVERY_UNAVAILABLE");
  assert.ok(f.calls.filter(c => c.name === "finish_dancer_table_request_alert").every(c => c.args.p_outcome === "retry"));
});
