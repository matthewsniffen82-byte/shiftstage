import assert from 'node:assert/strict';
import test, {before,after,beforeEach,afterEach} from 'node:test';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const id=n=>`97000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let db;
before(async()=>{
  db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create table app_users(id uuid primary key,role text,account_state text);
    create table venues(id uuid primary key,name text,is_active boolean default true);
    create table venue_follows(venue_id uuid,customer_id uuid,primary key(venue_id,customer_id));
    create table qr_redemptions(id uuid primary key,venue_id uuid,customer_id uuid);
    create table venue_customer_shares(customer_id uuid,venue_id uuid,name text,email text,city text,consented_at timestamptz default now(),primary key(customer_id,venue_id));
    grant usage on schema public to anon,authenticated,service_role;grant all on all tables in schema public to service_role;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/20261012012829_venue_guest_update_opt_ins.sql',import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261012030023_customer_club_privacy_links.sql',import.meta.url),'utf8'));
  await db.exec(readFileSync(new URL('../supabase/migrations/20261215070706_customer_club_contact_switches.sql',import.meta.url),'utf8'));
});
after(async()=>db?.close());
beforeEach(async()=>{
  await db.exec('begin');
  await db.query("insert into app_users values($1,'customer','active'),($2,'customer','active'),($3,'venue','active')",[id(1),id(2),id(3)]);
  await db.query("insert into venues values($1,'Club A'),($2,'Club B')",[id(10),id(11)]);
  await db.query("insert into venue_update_subscriptions(id,venue_id,channel,destination,name,manage_token) values($1,$4,'email','guest@example.test','Guest',rpad('email-token',43,'x')),($2,$4,'text','+17025550123','Guest',rpad('text-token',43,'x')),($3,$5,'email','other@example.test','Guest',rpad('other-token',43,'x'))",[id(20),id(21),id(22),id(10),id(11)]);
});
afterEach(async()=>db.exec('rollback'));
const list=async(user=1,email=null,phone=null,offset=0)=>(await db.query('select * from get_customer_club_privacy($1,$2,$3,$4)',[id(user),email,phone,offset])).rows;
const stop=async(sub,user=1,email=null,phone=null)=>(await db.query('select stop_customer_club_update($1,$2,$3,$4) result',[id(user),email,phone,id(sub)])).rows[0].result;

test('a verified email reveals only its channel and never exposes private management tokens',async()=>{
  const rows=await list(1,'GUEST@example.test');
  assert.equal(rows.length,1);assert.equal(rows[0].subscriptions.length,1);assert.equal(rows[0].subscriptions[0].channel,'email');
  assert.doesNotMatch(JSON.stringify(rows),/text-token|email-token|manage_token|other@example|1702555/);
  assert.equal((await list()).length,0);
});
test('verified phone and explicit private-link ownership independently grant access',async()=>{
  assert.equal((await list(1,null,'+17025550123'))[0].subscriptions[0].channel,'text');
  await db.query('insert into customer_update_links(customer_id,subscription_id) values($1,$2)',[id(1),id(21)]);
  assert.equal((await list())[0].subscriptions[0].id,id(21));
  assert.equal((await list(2)).length,0);
  assert.equal((await db.query('select count(*) n from venue_update_subscriptions where withdrawn_at is null')).rows[0].n,3);
});
test('owned guest-list receipts permit management but another guest or mismatched venue does not',async()=>{
  await db.query('insert into qr_redemptions values($1,$2,$3)',[id(30),id(10),id(1)]);
  await db.query("insert into venue_update_consent_events(subscription_id,source,source_id,channel,consent_version,sender_name) values($1,'guest_list',$2,'text','venue-updates-v1','Club A'),($3,'guest_list',$2,'email','venue-updates-v1','Club B')",[id(21),id(30),id(22)]);
  assert.equal((await list())[0].subscriptions[0].id,id(21));
  assert.equal((await list()).length,1);assert.equal((await list(2)).length,0);
});
test('unsubscribe authorizes each channel and preserves consent and visit records',async()=>{
  assert.equal(await stop(21,1,'guest@example.test'),false);
  assert.equal(await stop(22,1,'guest@example.test'),false);
  const before=(await db.query('select consented_at from venue_update_subscriptions where id=$1',[id(20)])).rows[0].consented_at;
  assert.equal(await stop(20,1,'guest@example.test'),true);assert.equal(await stop(20,1,'guest@example.test'),true);
  const row=(await list(1,'guest@example.test'))[0].subscriptions[0];assert.ok(row.withdrawnAt);
  assert.equal(Date.parse(row.consentedAt),new Date(before).getTime());
  assert.equal((await db.query('select withdrawn_at from venue_update_subscriptions where id=$1',[id(21)])).rows[0].withdrawn_at,null);
});
test('shared follower details appear without creating or inferring subscriptions',async()=>{
  await db.query("insert into venue_customer_shares(customer_id,venue_id,name,email,city) values($1,$2,'Guest','guest@example.test','Miami')",[id(1),id(11)]);
  const rows=await list();assert.equal(rows.length,1);assert.equal(rows[0].share.city,'Miami');assert.deepEqual(rows[0].subscriptions,[]);
  assert.equal((await list(2)).length,0);
});
test('inactive accounts and venue accounts cannot list or change customer preferences',async()=>{
  assert.equal((await list(3,'guest@example.test')).length,0);assert.equal(await stop(20,3,'guest@example.test'),false);
  await db.query("update app_users set account_state='disabled' where id=$1",[id(1)]);
  assert.equal((await list(1,'guest@example.test')).length,0);assert.equal(await stop(20,1,'guest@example.test'),false);
});
test('club pagination is stable, includes a lookahead, and neither duplicates nor drops the last page',async()=>{
  for(let n=100;n<124;n++){
    await db.query('insert into venues values($1,$2)',[id(n),`Club ${n}`]);
    await db.query("insert into venue_customer_shares(customer_id,venue_id,name,email,city) values($1,$2,'Guest','guest@example.test','')",[id(1),id(n)]);
  }
  const first=await list(),last=await list(1,null,null,20);
  assert.equal(first.length,21);assert.equal(last.length,4);
  assert.equal(new Set([...first.slice(0,20),...last].map(r=>r.venue_id)).size,24);
});
test('browser roles cannot inspect links or call privileged preference functions; service role can',async()=>{
  for(const role of ['anon','authenticated']) {
    const grants=(await db.query(`select has_table_privilege($1,'customer_update_links','SELECT') can_read,
      has_function_privilege($1,'get_customer_club_privacy(uuid,text,text,integer)','EXECUTE') can_list,
      has_function_privilege($1,'stop_customer_club_update(uuid,text,text,uuid)','EXECUTE') can_stop`,[role])).rows[0];
    assert.deepEqual(grants,{can_read:false,can_list:false,can_stop:false});
  }
  assert.equal((await db.query("select relrowsecurity from pg_class where oid='customer_update_links'::regclass")).rows[0].relrowsecurity,true);
  await db.exec('set local role service_role');assert.equal((await list(1,'guest@example.test')).length,1);
});

const permissions = async (user=1, email='guest@example.test', phone=null, offset=0) =>
  (await db.query('select * from get_customer_club_permissions($1,$2,$3,$4)',[id(user),email,phone,offset])).rows;
const follow = async (venue=11) => db.query('insert into venue_follows values($1,$2)',[id(venue),id(1)]);
async function start({user=1,email='guest@example.test',phone=null,venue=11,channel='email',destination=email,sub=null,consent=40,version='venue-updates-v1'}={}) {
  return (await db.query('select start_customer_club_update($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) result',
    [id(user),email,phone,id(venue),channel,destination,sub,id(consent),version,String(consent).padStart(43,'z')])).rows[0].result;
}

test('followed clubs appear without inferred grants, join existing choices once, and remain scoped',async()=>{
  await follow(10);await follow(11);
  const rows=await permissions();
  assert.deepEqual(rows.map(r=>[r.venue_name,r.following,r.active,r.share,r.subscriptions.length]),
    [['Club A',true,true,null,1],['Club B',true,true,null,0]]);
  assert.deepEqual(await permissions(2,null),[]);
  assert.doesNotMatch(JSON.stringify(rows),/manage_token|other@example|1702555/);
  await db.query("update app_users set account_state='disabled' where id=$1",[id(1)]);
  assert.deepEqual(await permissions(),[]);assert.equal(await start(),null);
});

test('an account opts in independently, withdraws and reconsents without replaying an earlier grant',async()=>{
  await follow();await db.exec('set local role service_role');
  const first=await start();
  assert.equal(first.destination,'guest@example.test');assert.equal(first.withdrawnAt,null);
  assert.doesNotMatch(JSON.stringify(first),/token/);
  assert.equal(await start(),null);
  const withdraw=async()=>db.query('select stop_customer_club_update($1,$2,null,$3)',[id(1),first.destination,first.id]);
  await withdraw();
  assert.equal(await start({sub:first.id}),null);
  const next=await start({sub:first.id,consent:41});assert.equal(next.id,first.id);
  await withdraw();assert.equal(await start({sub:first.id,consent:41}),null);
  const clubs=await permissions();
  assert.equal(clubs[1].subscriptions.length,1);assert.ok(clubs[1].subscriptions[0].withdrawnAt);
  assert.equal(clubs[0].subscriptions[0].withdrawnAt,null);assert.equal(clubs[1].share,null);
  const events=(await db.query("select source,customer_id,channel,sender_name from venue_update_consent_events")).rows;
  assert.deepEqual(events,[0,1].map(()=>({source:'account',customer_id:id(1),channel:'email',sender_name:'Club B'})));
});

test('mobile opt-in stays manageable by its guest and cannot claim another subscription',async()=>{
  await follow();const choice={channel:'text',destination:'+17025550199'};
  const first=await start(choice);assert.equal(first.channel,'text');
  const entry=(await permissions())[1].subscriptions[0];assert.equal(entry.id,first.id);assert.ok(entry.canRestart);
  assert.equal(await start({...choice,destination:'+17025550198'}),null);
  assert.equal(await start({...choice,venue:10,destination:'+17025550123'}),null);
  await db.query("insert into customer_update_links values ($1,$2)",[id(2),first.id]);
  assert.equal((await permissions(2,'other@test.example'))[0].subscriptions[0].canRestart,false);
  await db.query("select stop_customer_club_update($1,null,null,$2)",[id(1),first.id]);
  assert.equal(await start({...choice,user:2,email:'other@test.example',sub:first.id,consent:42}),null);
  assert.equal((await start({...choice,sub:first.id,consent:43})).id,first.id);
});

test('inactive clubs, stale destinations, unauthorized contacts and old versions fail closed',async()=>{
  assert.equal(await start(),null);
  await follow();assert.equal(await start({destination:'third@test.example'}),null);
  assert.equal(await start({version:'expired'}),null);
  assert.equal(await start({channel:'text',email:null,destination:'+17025550199'}),null);
  assert.equal(await start({channel:'text',phone:'+17025550123',destination:'+17025550199'}),null);
  await db.query('update venues set is_active=false where id=$1',[id(11)]);
  assert.equal(await start(),null);
  assert.equal((await db.query('select count(*) n from venue_update_consent_events')).rows[0].n,0);
});

test('only the server can read permissions or record new consent',async()=>{
  for(const role of ['anon','authenticated','service_role']) {
    const grants=(await db.query(`select
      has_function_privilege($1,'get_customer_club_permissions(uuid,text,text,integer,uuid)','EXECUTE') as can_list,
      has_function_privilege($1,'start_customer_club_update(uuid,text,text,uuid,text,text,uuid,uuid,text,text)','EXECUTE') as can_start`,[role])).rows[0];
    assert.deepEqual(grants,{can_list:role==='service_role',can_start:role==='service_role'});
  }
});
