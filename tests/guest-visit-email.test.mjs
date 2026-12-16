import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source=ts.transpileModule(readFileSync(new URL('../src/lib/dancr/guest-visit-email.ts',import.meta.url),'utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture({limited=false,unavailable=false}={}) {
  const emails=[],limits=[],exports={},jobs=[];
  const imports={
    'server-only':{},'node:crypto':{createHash},
    './public-request-rate-limit':{enforcePublicRequestRateLimit:async (_,options)=>{
      limits.push(options); if(limited)throw Error('Rate limit');
    }},
    './notification-delivery':{sendTransactionalEmail:async mail=>{
      emails.push(mail);if(unavailable)throw Error('Unavailable');return {delivered:true};
    }},
  };
  vm.runInNewContext(source,{exports,require:name=>imports[name],console:{warn(){}}});
  const client={async upsert(row, options){assert.equal(options.ignoreDuplicates,true);jobs.push(row);return {error:null};},from(){return this;},select(){return this;},eq(){return this;},maybeSingle:async()=>({data:{name:'Test Club'}})};
  return {emails,limits,jobs,deliver:job=>exports.deliverGuestReceipt(client,job.job_key,job.payload),send:kind=>exports.sendGuestVisitReceipt(client,{
    kind,email:'guest@example.test',venueId:'club',requestId:'private-request-id',passToken:'private-pass-token',
    phone:'7025550100',location:'Private hotel',request:{},
  })};
}

test('guest list, free entry and pickup have separate, stable keys and never include private data',async()=>{
  const f=fixture();
  for(const kind of ['guest_list','free_entry','ride','free_entry'])await f.send(kind);
  assert.equal(f.emails.length,0);
  assert.doesNotMatch(JSON.stringify(f.jobs),/private-|Private hotel|7025550100|requestId|passToken/);
  for(const job of f.jobs)await f.deliver(job);
  const [list,pass,ride,retry]=f.emails;
  assert.match(list.text,/guest list.*Test Club.*cover charge/);
  assert.doesNotMatch(list.text,/free entry/i);
  assert.match(pass.text,/free entry pass.*Test Club.*verify your arrival/);
  assert.match(ride.text,/Test Club received.*not yet confirmed/);
  assert.equal(pass.idempotencyKey,retry.idempotencyKey);
  assert.equal(new Set(f.emails.map(m=>m.idempotencyKey)).size,3);
  assert.doesNotMatch(JSON.stringify(f.emails),/private-|Private hotel|7025550100|unsubscribe|\/deals\/pass/);
  assert.ok(f.emails.every(m=>m.to==='guest@example.test'));
});
test('mail throttling and delivery failures leave the completed visit intact',async()=>{
  const f=fixture({limited:true}); await f.send('free_entry');
  assert.equal(f.limits[0].subject,'guest@example.test');
  assert.equal(f.emails.length,0);
  assert.equal(f.jobs.length,0);
  const down=fixture({unavailable:true});await down.send('ride');
  await assert.rejects(down.deliver(down.jobs[0]),/Unavailable/);
});
