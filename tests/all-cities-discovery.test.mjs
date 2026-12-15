import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as markets from '../src/lib/dancr/markets.ts';
import { isPublicDancerProfileEligible } from '../src/lib/dancr/profile-approval.ts';

const home = readFileSync('outputs/index.html', 'utf8');
function fn(name) {
  const start = home.indexOf(`    function ${name}(`);
  const end = home.indexOf('\n    }', start + 1) + '\n    }'.length;
  assert.ok(start >= 0 && end > start, name);
  return home.slice(start, end);
}
function context(values = {}) {
  return vm.createContext({
    ALL_CITIES: 'All cities', lastSpecificDiscoveryCity: 'Las Vegas',
    selectedCity: () => 'All cities', citySelect: { value: 'All cities' },
    markets: {}, allCitiesMarket: { dancers: [], venues: [] },
    ...values,
  });
}
function loadService(file, exportsToAdd = '') {
  const source = readFileSync(file, 'utf8') + exportsToAdd;
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, {
    exports, console: { log() {}, warn() {} }, process,
    require: name => ({
      './markets': markets,
      './profile-approval': { isPublicDancerProfileEligible },
    })[name] || {},
  });
  return exports;
}
function queryFixture(rows = []) {
  const queries = [];
  return { queries, from(table) {
    const log = { table, filters: [] }; queries.push(log);
    const query = new Proxy({}, { get(_target, method) {
      if (method === 'then') return resolve => Promise.resolve({
        data: rows.filter(row => log.filters.every(([kind, key, value]) => {
          // This fixture evaluates parent city/approval scope only. Filters on
          // optional embedded records do not remove their parent profile.
          if (typeof key === 'string' && key.includes('.')) return true;
          if (kind === 'gt') return row[key] > value;
          if (kind === 'ilike') return String(row[key]).toLowerCase() === String(value).toLowerCase();
          if (kind === 'eq' || kind === 'is') return row[key] === value;
          return true;
        })).sort((a,b) => log.filters.some(([kind, field, options]) => kind === "order" && field === "id" && !options?.referencedTable) ? String(a.id).localeCompare(String(b.id)) : 0).slice(0, log.filters.findLast(([kind, , options]) => kind === 'limit' && !options)?.[1] ?? rows.length), count: rows.length, error: null,
      }).then(resolve);
      return (...args) => { log.filters.push([method, ...args]); return query; };
    } });
    return query;
  } };
}

test('All cities is a discovery scope and never becomes a profile city', () => {
  assert.equal(markets.resolveMyDancrDiscoveryCity(' ALL CITIES '), 'All cities');
  assert.equal(markets.resolveMyDancrDiscoveryCity('Miami'), 'Miami');
  assert.equal(markets.resolveMyDancrCity('All cities'), 'Las Vegas');
  assert.ok(!markets.MYDANCR_AVAILABLE_CITIES.includes('All cities'));
});

test('combined dancer queries retain approval and visibility while city queries remain scoped', async () => {
  const service = loadService('src/lib/dancr/public.ts', '\nexport { getApprovedDancerRowsByCity };');
  const approved = city => ({ id: city, city, status: 'approved', verification_status: 'approved', is_public: true, disabled_at: null });
  const rows = [approved('Las Vegas'), approved('Miami'), approved('Atlanta'),
    { ...approved('hidden'), is_public: false }, { ...approved('pending'), status: 'pending' },
    { ...approved('disabled'), disabled_at: '2026-09-01' }];
  const all = queryFixture(rows);
  assert.deepEqual(Array.from((await service.getApprovedDancerRowsByCity(all, 'All cities')).rows, row => row.city), ['Atlanta', 'Las Vegas', 'Miami']);
  assert.ok(!all.queries[0].filters.some(([kind]) => kind === 'ilike'));
  assert.ok(all.queries[0].filters.some(([kind, n]) => kind === 'limit' && n === 101));
  const local = queryFixture(rows);
  assert.deepEqual(Array.from((await service.getApprovedDancerRowsByCity(local, 'Miami')).rows, row => row.city), ['Miami']);
});

test('city discovery includes all dancers in the seven populated demo venue rosters', async () => {
  const service = loadService('src/lib/dancr/public.ts', '\nexport { getApprovedDancerRowsByCity };');
  const counts = { afterglow: 80, aurora: 75, blueEmber: 85, echo: 100, starlight: 73, silverCircuit: 61, neonEmber: 50 };
  const rows = Object.entries(counts).flatMap(([venue, count]) => Array.from({ length: count }, (_, i) => ({
    id: `${venue}-${i}`, venue, city: 'Las Vegas', status: 'approved', verification_status: 'approved', is_public: true, disabled_at: null,
  })));
  const result = [], client = queryFixture(rows);
  let after = null;
  do {
    const page = await service.getApprovedDancerRowsByCity(client, 'Las Vegas', after);
    result.push(...page.rows);
    after = page.nextAfterId;
  } while (after);
  assert.equal(result.length, 524);
  for (const [venue, count] of Object.entries(counts)) assert.equal(result.filter(row => row.venue === venue).length, count);
});

test('TV feed and video count support All cities without a literal city filter', async () => {
  const service = loadService('src/lib/dancr/tv.ts', '\nexport { normalizeTvCity, publicTvRowsQuery };');
  const all = queryFixture();
  const empty = await service.getPublicMyDancrTvVideoCount(all, { city: 'All cities' });
  assert.equal(empty.approvedVideoCount, 0);
  assert.equal(empty.latestPublishedAt, null);
  assert.ok(!all.queries[0].filters.some(([kind]) => kind === 'ilike'));
  const local = queryFixture();
  await service.getPublicMyDancrTvVideoCount(local, { city: 'Miami' });
  assert.ok(local.queries[0].filters.some(([kind, key, value]) => kind === 'ilike' && key === 'dancer_profiles.city' && value === 'Miami'));
  const feed = queryFixture();
  service.publicTvRowsQuery(feed, { city: service.normalizeTvCity('All cities'), nowIso: new Date().toISOString(), limit: 24 });
  assert.ok(!feed.queries[0].filters.some(([kind]) => kind === 'ilike'));
  assert.ok(feed.queries[0].filters.some(([kind, key, value]) => kind === 'eq' && key === 'status' && value === 'approved'));
});

test('dancer mapping retains cities and grouping preserves score order across cities without duplicates', () => {
  const ctx = context({ formatLiveDistance: () => '',
    isWorkingTonight: profile => Boolean(profile.now),
    dailyRotationScore: profile => profile.order,
    upcomingSortValue: profile => profile.order,
    shiftStartMinutes: () => 0,
  });
  vm.runInContext(fn('mapLiveDancer') + fn('dancerGridPosition') + fn('dancerDirectoryGroups'), ctx);
  const mapped = ctx.mapLiveDancer({ id: 'miami', stageName: 'Luna', city: 'Miami' }, false, 0, {});
  assert.equal(mapped.city, 'Miami');
  const rows = ['Las Vegas', 'Las Vegas', 'Las Vegas', 'Miami', 'Atlanta'].map((city, order) => ({ id: order, city, order }));
  const groups = ctx.dancerDirectoryGroups(rows, 'All cities');
  assert.deepEqual(Array.from(groups.notWorkingNow, row => row.city), ['Las Vegas', 'Las Vegas', 'Las Vegas', 'Miami', 'Atlanta']);
  assert.equal(new Set(groups.notWorkingNow.map(row => row.id)).size, rows.length);
  assert.equal(ctx.dancerDirectoryGroups([], 'All cities').notWorkingNow.length, 0);
});

test('combined cards hide retired future schedules and retain profile identity', () => {
  const vegas = { id: 'vegas', slug: 'luna-vegas', name: 'Luna', city: 'Las Vegas', scheduled: true, shiftStartsAt: '2026-09-08T05:00:00Z' };
  const miami = { ...vegas, id: 'miami', slug: 'luna-miami', city: 'Miami' };
  const ctx = context({ allCitiesMarket: { dancers: [vegas, miami], venues: [] },
    internalProfileMatches: () => null,
    isWorkingTonight: () => false, isApprovedPublicProfile: () => true, withTrendingRank: p => p,
    cityTimeZone: city => city === 'Miami' ? 'America/New_York' : 'America/Los_Angeles',
  });
  vm.runInContext(fn('discoveryMarket') + fn('profileDiscoveryCity') + fn('homeDancerGridScheduleLabel') + fn('findDirectoryProfile') + fn('findProfile'), ctx);
  assert.equal(ctx.homeDancerGridScheduleLabel(vegas, 'All cities'), 'Not working now');
  assert.equal(ctx.homeDancerGridScheduleLabel(miami, 'All cities'), 'Not working now');
  assert.equal(ctx.findProfile('luna-miami').id, 'miami');
  assert.equal(ctx.findProfile('luna-vegas').id, 'vegas');
  assert.equal(ctx.citySelect.value, 'All cities');
});

test('All cities remains selected across dancer grid, TV, and Clubs', () => {
  const allOption = { value: 'All cities', hidden: false, disabled: false };
  const visited = [];
  const ctx = context({ activeTab: 'tv', lastSpecificDiscoveryCity: 'Miami',
    citySelect: { value: 'All cities', options: [allOption, { value: 'Miami' }] },
    venueSelect: { value: 'club' }, syncHomeDestinationLocation: tab => visited.push(tab),
    loadLiveDiscovery: city => visited.push(city),
  });
  vm.runInContext(fn('syncDiscoveryCityScope'), ctx);
  ctx.syncDiscoveryCityScope();
  assert.equal(ctx.citySelect.value, 'All cities');
  assert.equal(allOption.hidden, false);
  ctx.activeTab = 'venues'; ctx.syncDiscoveryCityScope();
  assert.equal(ctx.citySelect.value, 'All cities');
  assert.equal(allOption.disabled, false);
  ctx.activeTab = 'dancers'; ctx.syncDiscoveryCityScope();
  assert.equal(ctx.citySelect.value, 'All cities');
  assert.equal(ctx.venueSelect.value, 'club');
  assert.deepEqual(visited, []);
});


test('combined venues retain city labels, separate matching names, and ignore the local radius', () => {
  const ctx = context({ stateByCity: { Miami: 'FL', 'Las Vegas': 'NV' },
    liveVenueCoordinate: value => value ?? null,
    venueDistanceMiles: () => 2000, selectedRadiusMiles: () => 25,
    venueDistanceLabel: () => '',
    publicVenueRecordScore: () => 0, mergePublicVenueRecords: a => a,
  });
  vm.runInContext(['mapLiveVenue', 'dedupePublicVenues', 'venueDetails', 'venueWithinSelectedRadius'].map(fn).join('\n'), ctx);
  const miami = ctx.mapLiveVenue({ id: 'miami', name: 'The Club', city: 'Miami' }, 'All cities', {});
  const vegas = ctx.mapLiveVenue({ id: 'vegas', name: 'The Club', city: 'Las Vegas' }, 'All cities', {});
  const venues = ctx.dedupePublicVenues([miami, vegas, miami]);
  assert.equal(venues.length, 2);
  assert.equal(ctx.venueDetails(miami, 'All cities').city, 'Miami');
  assert.equal(ctx.venueDetails(miami, 'All cities').state, 'FL');
  assert.equal(ctx.venueWithinSelectedRadius(miami), true);
  ctx.selectedCity = () => 'Miami';
  assert.equal(ctx.venueWithinSelectedRadius(miami), false);
});

test('combined club filters and profile references distinguish same-named venues', () => {
  const miami = { id: 'miami', slug: 'club-miami', name: 'The Club', city: 'Miami' };
  const vegas = { id: 'vegas', slug: 'club-vegas', name: 'The Club', city: 'Las Vegas' };
  const ctx = context({ allCitiesMarket: { venues: [vegas, miami] },
    slugify: value => value.toLowerCase().replaceAll(' ', '-'),
    venueSelect: { value: 'miami' }, venueWithinSelectedRadius: () => true,
  });
  vm.runInContext(['discoveryMarket', 'resolveVenueByName', 'selectedVenueFilter', 'profileMatchesVenueFilter', 'venueMatchesCurrentFilter'].map(fn).join('\n'), ctx);
  assert.equal(ctx.resolveVenueByName('miami'), miami);
  assert.equal(ctx.resolveVenueByName('club-vegas'), vegas);
  assert.equal(ctx.venueMatchesCurrentFilter(miami), true);
  assert.equal(ctx.venueMatchesCurrentFilter(vegas), false);
  assert.equal(ctx.profileMatchesVenueFilter({ venueId: 'miami', venue: 'The Club', city: 'Miami' }), true);
  assert.equal(ctx.profileMatchesVenueFilter({ venueId: 'vegas', venue: 'The Club', city: 'Las Vegas' }), false);
  ctx.venueSelect.value = 'all';
  assert.equal(ctx.venueMatchesCurrentFilter(vegas), true);
  assert.equal(ctx.citySelect.value, 'All cities');
});

test('combined club counts use each venue city and only working dancers', () => {
  const seen = [];
  const ctx = context({ venueDancers: city => { seen.push(city); return [{now:city === 'Miami'}, {now:false}]; },
    discoveryMarket: () => ({}), isWorkingTonight: profile => profile.now,
  });
  vm.runInContext(fn('venueWorkingNowCount'), ctx);
  assert.equal(ctx.venueWorkingNowCount({ name: 'The Club', city: 'Miami' }, 'All cities'), 1);
  assert.equal(ctx.venueWorkingNowCount({ name: 'The Club', city: 'Las Vegas' }, 'All cities'), 0);
  assert.deepEqual(seen, ['Miami', 'Las Vegas']);
});


test('public venue API combines active cities and preserves a single-city query', async () => {
  const client = queryFixture([
    { id: 'vegas', name: 'The Club', city: 'Las Vegas', is_active: true, has_active_club_deal: true },
    { id: 'miami', name: 'The Club', city: 'Miami', is_active: true, has_active_club_deal: true },
    { id: 'paused', name: 'Paused Club', city: 'Miami', is_active: true, has_active_club_deal: false },
    { id: 'inactive', city: 'Atlanta', is_active: false },
  ]);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync('app/api/public/venues/route.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, URL, require: name => {
    if (name === 'next/server') return { NextResponse: { json: Response.json } };
    if (name.endsWith('/markets')) return markets;
    if (name.endsWith('/admin')) return { createAdminSupabaseClient: () => client };
    if (name.endsWith('/public')) return { formatVenueHours: () => '' };
    if (name.endsWith('/responsive-image')) return { responsivePublicImage: () => null };
    if (name.endsWith('/venue-branding')) return { verifiedVenueLogoUrl: () => null };
    if (name.endsWith('/api')) return { apiError: error => { throw error; } };
    return {};
  } });
  const get = async city => (await exports.GET(new Request('https://example.test/api/public/venues?city=' + encodeURIComponent(city)))).json();
  assert.deepEqual((await get('All cities')).venues.map(v => v.id), ['vegas', 'miami']);
  assert.deepEqual((await get('Miami')).venues.map(v => v.id), ['miami']);
  assert.deepEqual((await get('New York')).venues, []);
});


test('saved venues from different cities remain visible in the combined dashboard', () => {
  const miami = { id: 'miami', name: 'The Club', city: 'Miami' };
  const vegas = { id: 'vegas', name: 'The Club', city: 'Las Vegas' };
  const ctx = context({ allCitiesMarket: { venues: [vegas, miami] },
    followedVenuesByCity: { Miami: ['The Club'] }, isCustomerSession: () => true,
  });
  vm.runInContext(fn('discoveryMarket') + fn('followedVenues'), ctx);
  assert.deepEqual(Array.from(ctx.followedVenues('All cities'), v => v.id), ['miami']);
  ctx.isCustomerSession = () => false;
  assert.equal(ctx.followedVenues('All cities').length, 0);
});
