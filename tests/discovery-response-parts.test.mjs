import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { gzipSync } from 'node:zlib';
import ts from 'typescript';

const code = ts.transpileModule(readFileSync('app/api/public/discovery/route.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function fixture({ venueRows, part, extras, profiles, venueFailure = false, rankingGate, venueGate, openingVenues } = {}) {
  const calls = { ranked: 0, lineups: 0, rateLimits: 0, venues: 0, popularity: 0, deals: [] };
  const profile = { id: 'dancer', venueId: 'club', shiftId: 'shift', ...extras };
  const deal = { id: 'entry', venueId: 'club' };
  const ranked = { dancers: profiles || [profile], tonightDancers: profiles || [profile], nextCursor: 'next', statusCounts: { now: 300, not_now: 40 }, cookie: 'visitor=ranked' };
  const query = {};
  let range;
  for (const name of ['select', 'eq', 'order', 'range']) query[name] = () => query;
  query.range = (start,end) => {range=[start,end];return query};
  query.then = (resolve, reject) => Promise.resolve(venueGate).then(() => {
    if (venueFailure) throw new Error('club database unavailable');
    if(venueRows)return {data:venueRows.slice(range[0],range[1]+1)};
    return { data: [{ id: 'club', name: 'Club', slug: 'club' }] };
  }).then(resolve, reject);
  const deps = {
    'next/server': { NextResponse: { json: (body, options = {}) => ({ body, ...options }) } },
    '@/src/lib/supabase/admin': { createAdminSupabaseClient: () => ({ from: table => { assert.equal(table, 'venues'); calls.venues++; return query; } }) },
    '@/src/lib/security/request-client-address': { requestClientAddress: () => 'test-client' },
    '@/src/lib/dancr/public-club-lineups': { getPublicClubLineups: async (_client, city, ids) => {
      calls.lineups++;
      assert.equal(city, 'Las Vegas');
      assert.deepEqual([...(await ids)], ['club']);
      return { dancers: [profile], tonightDancers: [profile], statusCounts: { now: 31, not_now: 10, nowByVenue: { club: 31 } } };
    } },
    '@/src/lib/dancr/public-directory': { getRankedDirectoryPage: async (_db, _request, options) => {
      calls.ranked++;
      if (openingVenues) await options.loadOpeningVenues(openingVenues);
      await rankingGate;
      return ranked;
    } },
    '@/src/lib/dancr/discovery-pagination': { parseDiscoveryCursor: () => '', directoryFilter: () => 'now', directoryVenue: () => undefined },
    '@/src/lib/dancr/markets': { findAvailableMyDancrCity: () => 'Las Vegas', isAllMyDancrCities: () => false },
    '@/src/lib/dancr/deals': { getActiveClubDealListsForVenues: async (_client, ids) => { calls.deals.push([...ids]); return new Map([['club', [deal]]]); } },
    '@/src/lib/dancr/public-club-deal': { toPublicClubDeal: value => value },
    '@/src/lib/dancr/deal-attribution': { createDancerDealAttributionToken: value => `signed:${value.dancerId}:${value.dealId}` },
    '@/src/lib/dancr/public': { formatVenueHours: () => '', getPublicVenuePopularity: async () => { calls.popularity++; return new Map(); } },
    '@/src/lib/dancr/public-cache-policy': { PRIVATE_NO_STORE_CACHE_CONTROL: 'private, no-store', PUBLIC_DYNAMIC_CACHE_CONTROL: 'private, no-store' },
    '@/src/lib/dancr/responsive-image': { responsivePublicImage: () => null },
    '@/src/lib/dancr/venue-branding': { verifiedVenueLogoUrl: () => null },
    '@/src/lib/security/safe-error-metadata': { safeErrorMetadata: () => ({}) },
    '@/src/lib/api-error-policy': { PublicApiError: class extends Error {} },
    '@/src/lib/dancr/public-request-rate-limit': { PublicRequestRateLimitError: class extends Error {}, enforcePublicRequestRateLimit: async () => { calls.rateLimits++; } },
  };
  const exports = {};
  vm.runInNewContext(code, { exports, URL, console: { error() {} }, require: name => { assert.ok(deps[name], name); return deps[name]; } });
  return { calls, run: () => exports.GET(new Request(`https://example.invalid/api/public/discovery?city=Las+Vegas${part ? `&part=${part}` : ''}`)) };
}

test('card responses keep the approved main and signed deal without repeating secondary media or tonight cards', async () => {
  const extras = { city: 'Las Vegas', slug: 'fixture', primaryPhotoUrl: 'main', primaryPhotoSrcSet: 'responsive',
    avatarPhotoUrl: 'main', avatarPhotoSrcSet: 'responsive', galleryPhotoUrls: ['other','main'],
    galleryPhotoSrcSets: ['other-sizes','responsive'], galleryPhotoIds: ['a','b'], galleryPhotoLikeCounts: [10,20] };
  const { body } = await fixture({ part: 'dancers&cards=1', extras }).run();
  const card = body.dancers[0];
  assert.equal(card.galleryCount, 2);
  assert.equal(card.galleryPhotoIds[0], 'b');
  assert.equal(card.galleryPhotoLikeCounts[0], 20);
  assert.equal(card.primaryPhotoSrcSet, 'responsive');
  assert.equal(card.dealAttributionToken, 'signed:dancer:entry');
  assert.doesNotMatch(JSON.stringify(body), /other|galleryPhotoUrls|galleryPhotoSrcSets|avatarPhotoSrcSet/);
  assert.deepEqual(JSON.parse(JSON.stringify(body.tonightDancers)), [{ id: 'dancer', city: 'Las Vegas' }]);
  const legacy = await fixture({ part: 'dancers', extras }).run();
  assert.equal(legacy.body.tonightDancers[0].galleryPhotoUrls.length, 2);
});

test('a 24-card grid sends less compressed JSON than the full profile response', async t => {
  const profiles = Array.from({ length: 24 }, (_, i) => {
    const urls = [0, 1, 2].map(j => 'https://media.example.invalid/approved/fixture-' + i + '/photo-' + j);
    const sets = urls.map(url => [96, 160, 320, 480, 640, 1280, 2048].map(w => url + '-' + w + '.webp ' + w + 'w').join(', '));
    return {
      id: 'id-' + i, slug: 'fixture-' + i, city: 'Las Vegas', venueId: 'club', shiftId: 'shift-' + i,
      primaryPhotoUrl: urls[0], primaryPhotoSrcSet: sets[0], avatarPhotoUrl: urls[0], avatarPhotoSrcSet: sets[0],
      galleryPhotoUrls: urls, galleryPhotoSrcSets: sets, galleryPhotoIds: urls.map((_, j) => i + '-' + j),
      galleryPhotoLikeCounts: [0, 1, 2], galleryPhotoPins: [false, false, false],
    };
  });
  const measure = async part => {
    const { body } = await fixture({ part, profiles }).run();
    assert.equal(body.dancers.length, profiles.length);
    const json = Buffer.from(JSON.stringify(body));
    return { bytes: json.length, gzip: gzipSync(json).length };
  };
  const full = await measure('dancers');
  const compact = await measure('dancers&cards=1');
  t.diagnostic(JSON.stringify({ full, compact }));
  assert.ok(compact.bytes < full.bytes && compact.gzip < full.gzip);
});

test('combined discovery enriches venues before the ranked dancer read completes', async () => {
  const gate = Promise.withResolvers();
  const { calls, run } = fixture({ rankingGate: gate.promise });
  const response = run();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.ranked, 1);
    assert.equal(calls.popularity, 1);
    assert.deepEqual(calls.deals, [['club']]);
  } finally {
    gate.resolve();
  }
  assert.equal((await response).body.ok, true);
});

test('dancer batches skip city-wide club queries while retaining current ranking, totals and signed deals', async () => {
  const { calls, run } = fixture({ part: 'dancers', venueFailure: true });
  const result = await run();
  assert.equal(result.body.ok, true);
  assert.equal(calls.ranked, 1); assert.equal(calls.venues, 0); assert.equal(calls.popularity, 0);
  assert.deepEqual(calls.deals, [['club']]);
  assert.equal(result.body.dancers[0].dealAttributionToken, 'signed:dancer:entry');
  assert.equal(result.body.tonightDancers[0].activeDeal.id, 'entry');
  assert.equal(result.body.statusCounts.now, 300); assert.equal(result.body.nextCursor, 'next');
  assert.equal(result.body.venues, undefined);
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.equal(result.headers['set-cookie'], 'visitor=ranked');
});

test('opening deals run once per club and only the final verified club can supply attribution', async () => {
  const { calls, run } = fixture({ part: 'dancers', openingVenues: ['club', 'empty'], profiles: [
    { id: 'moved', venueId: 'new-club', shiftId: 'new-shift' },
    { id: 'same', venueId: 'club', shiftId: 'shift' },
    { id: 'other', venueId: 'empty', shiftId: 'shift2' },
  ] });
  const result = await run();
  assert.deepEqual(calls.deals, [['club', 'empty'], ['new-club']]);
  const [moved, same, empty] = result.body.dancers;
  assert.equal(moved.activeDeal, null);
  assert.equal(moved.dealAttributionToken, null);
  assert.equal(same.dealAttributionToken, 'signed:same:entry');
  assert.equal(empty.activeDeal, null);
});

test('independent club metadata does not rerank dancers or replace their visitor cookie', async () => {
  const { calls, run } = fixture({ part: 'venues' }); const result = await run();
  assert.equal(calls.ranked, 0); assert.equal(calls.venues, 1); assert.equal(calls.popularity, 1);
  assert.equal(result.body.venues[0].activeDeal.id, 'entry');
  assert.equal(result.body.dancers, undefined); assert.equal(result.headers['set-cookie'], undefined);
});

test('legacy callers still receive the combined response and invalid response parts do no database work', async () => {
  const combined = fixture(); const result = await combined.run();
  assert.equal(result.body.dancers.length, 1); assert.equal(result.body.venues.length, 1);
  const invalid = fixture({ part: 'invalid' }); assert.equal((await invalid.run()).status, 400);
  assert.equal(invalid.calls.ranked + invalid.calls.venues, 0);
});

test('opening Clubs starts the lineup read before venue metadata arrives', async () => {
  const gate = Promise.withResolvers();
  const { calls, run } = fixture({ part: 'clubs', venueGate: gate.promise });
  const response = run();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.venues, 1);
    assert.equal(calls.lineups, 1);
    assert.equal(calls.popularity, 0);
    assert.deepEqual(calls.deals, []);
  } finally {
    gate.resolve();
  }
  assert.equal((await response).body.ok, true);
  assert.equal(calls.popularity, 1);
});

test('club directory returns direct lineups and full counts without a city-wide ranked page', async () => {
  const { calls, run } = fixture({ part: 'clubs' }); const result = await run();
  assert.equal(calls.ranked, 0); assert.equal(calls.lineups, 1); assert.equal(calls.rateLimits, 1);
  assert.equal(result.body.venues[0].workingNowCount, 31);
  assert.equal(result.body.dancers.length, 1); assert.equal(result.body.nextCursor, null);
  assert.equal(result.body.dancers[0].dealAttributionToken, 'signed:dancer:entry');
  assert.equal(result.body.statusCounts.nowByVenue.club, 31);
  assert.equal(result.headers['cache-control'], 'private, no-store');
});

test("independent club metadata pages beyond city and nationwide cutoffs",async()=>{
  for(const n of [201,801]){
    const venueRows=Array.from({length:n},(_,i)=>({id:"club-"+i,slug:"club-"+i,name:"Club "+i}));
    const f=fixture({part:'venues',venueRows});
    const {body}=await f.run();
    assert.equal(body.venues.length,n);
    assert.equal(body.venues.at(-1).id,"club-"+(n-1));
    assert.equal(f.calls.venues,Math.ceil(n/200));
  }
});
