import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { clubStage, clubNextStep } from '../app/admin/admin-club-stage.ts';
import { adminAttentionItems } from '../app/admin/admin-attention.ts';
import { adminWorkspaceCounts } from '../app/admin/admin-workspace-counts.ts';

function load(file, modules) {
  const exports = {};
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {compilerOptions:{
    target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS
  }}).outputText;
  vm.runInNewContext(compiled, {exports, require: name => modules[name], URL, console});
  return exports;
}

const sampleClubs = [
  { id:'draft', is_active:false, page_review_status:'admin_draft' },
  { id:'waiting', is_active:false, page_review_status:'venue_review' },
  { id:'changes', is_active:false, page_review_status:'changes_requested' },
  { id:'hidden', is_active:false, page_review_status:'published', published_at:'2026-11-01' },
  { id:'no-offer', is_active:true, page_review_status:'published', has_active_club_deal:false },
  { id:'live', is_active:true, page_review_status:'published', has_active_club_deal:true },
];
test('the stage filters keep hidden clubs separate from new setup, waiting and corrections', () => {
  assert.deepEqual(sampleClubs.map(clubStage), ['setup','waiting','changes','hidden','hidden','live']);
  assert.equal(clubNextStep(sampleClubs[0]),'Connect manager');
  assert.equal(clubNextStep(sampleClubs[4]),'Add an active deal');
});

function fixture(rows) {
  return { from(table) {
    let records = rows[table] || [];
    const query = new Proxy({}, {get(_, action) {
      if (action === 'then') return resolve => resolve({count:records.length, data:records});
      return (key,value) => {
        if (action === 'eq') records = records.filter(row => row[key] === value);
        if (action === 'neq') records = records.filter(row => row[key] !== value);
        if (action === 'is') records = records.filter(row => (row[key] ?? null) === value);
        if (action === 'in') records = records.filter(row => value.includes(row[key]));
        if (action === 'lt') records = records.filter(row => row[key] < value);
        return query;
      };
    }});
    return query;
  }};
}

test('pending totals count each task once, omit archived or waiting items and separate urgent reports', async () => {
  const ops = load('src/lib/dancr/admin-operations.ts', {'./shift-presence': {}, '../security/safe-error-metadata': {}});
  const data = await ops.getAdminOperationsCenter(fixture({
    venues:[...sampleClubs,{...sampleClubs[0],admin_deleted_at:'yesterday'}, {...sampleClubs[2],admin_archived_at:'yesterday'}],
    content_reports:[{status:'open',priority:'urgent'},{status:'open',priority:'normal'},{status:'resolved',priority:'urgent'}],
    support_threads:[{status:'answered'}, {status:'open'},{status:'open',admin_archived_at:'yesterday'}],
    dancer_profiles:[{status:'rejected'}],
  }));
  assert.deepEqual(Array.from(data.warnings), []);
  assert.equal(data.attention.venues, 1);
  assert.equal(data.attention.clubPageChanges, 1);
  assert.equal(data.attention.reports, 1);
  assert.equal(data.attention.urgent, 1);
  assert.equal(data.attention.support, 1);
  assert.equal(data.attention.total, 5);
  assert.equal(data.followUp.awaitingClub, 1);
  assert.equal(data.followUp.answered, 1);
  assert.equal(data.followUp.corrections, 1);
  assert.equal(data.live.activeVenueCount, 1);
  assert.equal(adminWorkspaceCounts(data).approvals.value, 2);
  data.warnings.push({section:'Urgent cases'});
  assert.equal(adminWorkspaceCounts(data).home.value, null);
  assert.equal(adminAttentionItems(data).find(item=>item.key==='urgent').value, null);
});

const routeMocks = role => ({
  'next/server':{NextResponse:{json:Response.json}},
  '@/src/lib/api':{apiError:()=>new Response(null,{status:403}), PublicApiError:Error},
  '@/src/lib/supabase/request':{createRequestSupabaseContext:async()=>({client:{},user:{id:'staff'}})},
  '@/src/lib/dancr/admin':{requireAdmin:async (_client,_user,scope)=>{
    if (role !== 'owner' && scope !== 'workspace' && scope !== role) throw new Error('forbidden');
    return role;
  }},
});
test('support cannot retrieve managed account links', async () => {
  const account = load('app/api/admin/search/route.ts',routeMocks('support'));
  assert.equal((await account.GET({url:'https://example.test/?accountId=00000000-0000-4000-8000-000000000001'})).status,403);
});

test('stalled view only returns processing files older than 30 minutes and never signs private previews', async () => {
  const db = fixture({admin_media_workspace:[
    {queue_key:'stuck', stage:'processing',updated_at:'2020-01-01'},
    {queue_key:'new', stage:'processing',updated_at:new Date().toISOString()},
    {queue_key:'ready',stage:'staff',updated_at:'2020-01-01'}
  ]});
  const route = load('app/api/admin/media-workspace/route.ts',{...routeMocks('reviewer'),
    '@/src/lib/supabase/admin':{createAdminSupabaseClient:()=>db}});
  const result = await route.GET({url:'https://example.test/?view=stalled'});
  assert.deepEqual((await result.json()).items.map(row=>row.queue_key), ['stuck']);
});
