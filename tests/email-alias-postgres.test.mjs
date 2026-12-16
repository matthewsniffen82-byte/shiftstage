import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const folder = 'supabase/migrations/';
const base = readFileSync(folder + '20261029030601_admin_review_email_alerts.sql', 'utf8');
const cases = readFileSync(folder + '20261031020951_internal_case_operations.sql', 'utf8');
const aliases = readFileSync(folder + readdirSync(folder).find(name => name.endsWith('_email_alias_routing.sql')), 'utf8');
const media = readFileSync(folder + readdirSync(folder).find(name => name.endsWith('_unified_club_dancer_review.sql')), 'utf8');
const applications = readFileSync(folder + readdirSync(folder).find(name => name.endsWith('_club_application_shared_approval_email.sql')), 'utf8');
const id = n => `ac000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function fixture() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema private; grant usage on schema private to service_role;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz,banned_until timestamptz);
    create table public.app_users(id uuid primary key,email text,role text,admin_workspace_role text default 'owner',account_state text default 'active');
    create table public.notifications(id uuid primary key default gen_random_uuid(),recipient_id uuid,notification_type text,channel text,title text,body text,payload jsonb,sent_at timestamptz);
    create table public.venue_signup_requests(id uuid primary key,venue_name text,status text);
    create table public.venues(id uuid primary key,name text,page_review_status text,page_review_notes text,page_reviewed_at timestamptz,updated_at timestamptz default now());
    create table public.venue_club_deal_requests(id uuid primary key,venue_id uuid,offer_title text,request_type text,status text default 'pending');
    create table public.content_reports(id uuid primary key,target_label text,status text default 'open',case_kind text);
    create table public.dmca_cases(id uuid primary key,status text default 'received');
    create table public.dmca_counter_notices(id uuid primary key,case_id uuid);
    create table public.dancer_profiles(id uuid primary key,user_id uuid,stage_name text);
    create table public.image_moderation_records(id uuid primary key,user_id uuid,decision text,upload_context text,club_reviewed_at timestamptz);
    create table public.mydancr_tv_videos(id uuid primary key,dancer_id uuid,status text,upload_validation_pending boolean,moderation_details jsonb,club_reviewed_at timestamptz);
    grant select on public.app_users,public.content_reports to service_role;`);
  await db.exec(base);
  await db.exec(cases.slice(cases.indexOf('alter table public.admin_review_email_deliveries alter column'), cases.indexOf('create function public.enqueue_case_alerts()')));
  await db.exec(aliases);
  await db.exec(media.slice(media.indexOf('create function private.route_individual_admin_review_email()')));
  await db.exec(applications);
  return db;
}
async function event(db, key, kind, source = id(80)) {
  await db.query("insert into public.admin_review_email_events(event_key,kind,source_id,title,body) values($1,$2,$3,'Review','Open private queue') on conflict do nothing", [key, kind, source]);
}
async function target(db, key, mailbox) {
  const job = (await db.query("update public.admin_review_email_deliveries set status='sending',lease_id=gen_random_uuid(),lease_until=now()+interval '1 minute' where event_key=$1 and mailbox=$2 returning id,lease_id", [key, mailbox])).rows[0];
  return (await db.query('select public.admin_review_email_target($1,$2) as target', [job.id, job.lease_id])).rows[0].target;
}

test('one verified club application emails only Approvals and leaves each active owner one dashboard alert', async () => {
  const db = await fixture();
  try {
    for (const [n, role, state] of [[1, 'owner', 'active'], [2, 'owner', 'active'], [3, 'reviewer', 'active'], [4, 'owner', 'disabled']]) {
      await db.query("insert into public.app_users(id,role,admin_workspace_role,account_state) values($1,'admin',$2,$3)", [id(n), role, state]);
    }
    const request = id(40);
    await db.query("insert into public.venue_signup_requests values($1,'Test Club','awaiting_email_confirmation')", [request]);
    assert.equal((await db.query('select * from public.admin_review_email_events')).rows.length, 0);
    for (let i = 0; i < 2; i++) {
      await db.query("update public.venue_signup_requests set status='pending' where id=$1", [request]);
    }
    assert.deepEqual((await db.query('select recipient_id,channel,payload from public.notifications order by recipient_id')).rows,
      [1, 2].map(n => ({
        recipient_id: id(n), channel: 'in_app',
        payload: { kind: 'admin_review', reviewKind: 'club_application', sourceId: request, emailPath: '/admin?alert=club_application' },
      })));
    const key = 'venue_signup_requests:' + request;
    const mailbox = 'approvals@mydancr.com';
    assert.deepEqual((await db.query('select event_key,mailbox,recipient_id,status from public.admin_review_email_deliveries')).rows,
      [{ event_key: key, mailbox, recipient_id: null, status: 'pending' }]);
    const delivery = await target(db, key, mailbox);
    assert.equal(delivery.email, mailbox);
    assert.equal(delivery.sourceId, request);
  } finally { await db.close(); }
});

test('new review events get exactly one shared copy and each category resolves to its allowed alias', async () => {
  const db = await fixture();
  try {
    for (const kind of ['club_application', 'deal_request', 'page_changes', 'media_approval', 'copyright_case']) {
      await event(db, kind, kind); await event(db, kind, kind);
      const mailbox = kind === 'copyright_case' ? 'dmca@mydancr.com' : 'approvals@mydancr.com';
      assert.equal((await target(db, kind, mailbox)).email, mailbox);
    }
    assert.equal((await db.query('select count(*)::int as n from public.admin_review_email_deliveries')).rows[0].n, 5);
    await event(db, 'compliance:new', 'content_report');
    assert.equal((await db.query("select count(*)::int as n from public.admin_review_email_deliveries where event_key='compliance:new'")).rows[0].n, 0);
  } finally { await db.close(); }
});

test('wrong-category aliases, changed destinations and closed safety cases cannot be sent', async () => {
  const db = await fixture();
  try {
    await event(db, 'review', 'media_approval');
    await db.query("insert into public.admin_review_email_deliveries(event_key,mailbox) values('review','dmca@mydancr.com')");
    assert.equal(await target(db, 'review', 'dmca@mydancr.com'), null);
    await db.query("update public.admin_review_email_deliveries set destination='old@example.invalid' where event_key='review' and mailbox='approvals@mydancr.com'");
    assert.equal(await target(db, 'review', 'approvals@mydancr.com'), null);
    await assert.rejects(db.query("insert into public.admin_review_email_deliveries(event_key,mailbox) values('review','arbitrary@example.invalid')"));
    await assert.rejects(db.query("insert into public.admin_review_email_deliveries(event_key) values('review')"));
    await db.query("insert into public.content_reports(id,case_kind) values($1,'safety')", [id(80)]);
    await event(db, 'compliance:case', 'content_report');
    await db.query("insert into public.admin_review_email_deliveries(event_key,mailbox) values('compliance:case','safety@mydancr.com')");
    const open = await target(db, 'compliance:case', 'safety@mydancr.com');
    assert.equal(open.kind, 'compliance_case');
    assert.equal(open.email, 'safety@mydancr.com');
    await db.query("update public.content_reports set status='resolved' where id=$1", [id(80)]);
    assert.equal(await target(db, 'compliance:case', 'safety@mydancr.com'), null);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query('select * from public.admin_review_email_deliveries'));
      await assert.rejects(db.query('select public.admin_review_email_target($1,$2)', [id(1), id(2)]));
      await assert.rejects(db.query('select private.queue_admin_review_alias()'));
      await db.exec('reset role');
    }
  } finally { await db.close(); }
});
