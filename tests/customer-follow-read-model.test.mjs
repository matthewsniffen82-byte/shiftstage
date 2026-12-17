import * as pages from "../src/lib/dancr/collection-pages.ts";
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { isPublicDancerProfileEligible } from "../src/lib/dancr/profile-approval.ts";

const source = readFileSync(new URL("../src/lib/dancr/customer.ts", import.meta.url), "utf8");
const home = readFileSync(new URL("../outputs/index.html", import.meta.url), "utf8");
const publicDancer = id => ({ id, user_id: "owner-" + id, slug: id, stage_name: id, city: "Las Vegas", status: "approved", verification_status: "approved", is_public: true, disabled_at: null, venue_approved_at: null, dancer_photos: [] });
function savedFixture() {
  const queries = [];
  const rows = [publicDancer("one"), publicDancer("two"), publicDancer("three"),
    { ...publicDancer("private"), is_public: false },
    { ...publicDancer("disabled"), disabled_at: "2026-09-01" },
    { ...publicDancer("pending"), status: "pending_review", verification_status: "pending" },
  ];
  function client(kind) {
    return { from(table) {
      const queryLog = { kind, table, filters: [], fields: "" };
      queries.push(queryLog);
      const query = {
        select(fields) { queryLog.fields = fields; return query; },
        eq(key, value) { queryLog.filters.push([key, value]); return query; },
        is(key, value) { queryLog.filters.push([key, value]); return query; },
        in(key, value) { queryLog.ids = value; return query; },
        range() { return query; }, gt() { return query; }, order() { return query; },
        then(resolve) {
          let data = [];
          if (kind === "customer") {
            assert.ok(queryLog.filters.some(([key, value]) => key === "customer_id" && value === "signed-in-customer"));
            if (table === "follows") data = rows.map((dancer, index) => ({
              dancer_id: dancer.id, notifications_enabled: true,
              // Reproduce production: customer RLS omits otherwise approved
              // profiles without the old venue-approval prerequisite.
              dancer_profiles: index === 0 ? dancer : null,
            }));
          } else {
            assert.ok(["dancer_profiles", "shifts"].includes(table), "The public reader must never query another customer's private follows");
            assert.ok(queryLog.ids.every(id => rows.some(row => row.id === id)), "Public lookups remain bounded to the customer's referenced dancers");
            if (table === "dancer_profiles") data = rows.filter(row => queryLog.ids.includes(row.id) && queryLog.filters.every(([key, value]) => row[key] === value));
            else assert.ok(queryLog.filters.some(([key, value]) => key === "status" && value === "posted"));
          }
          return Promise.resolve({ data, error: null }).then(resolve);
        },
      };
      return query;
    } };
  }
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, console,
    require: name => ({
      "./collection-pages": pages, "./public": {
        isApprovedPublicDancerRow: isPublicDancerProfileEligible,
        async getVerifiedDancerUserIds(_client, ids) {
          assert.deepEqual(Array.from(ids), ["owner-one", "owner-two", "owner-three"]);
          return new Set(["owner-one"]);
        },
      },
      "./responsive-image": { responsivePublicImage: (_, bucket, path) => path ? {
        imageUrl: 'https://example.invalid/' + path, imageSrcSet: 'https://example.invalid/' + path + ' 96w',
        imageFocalX: 36, imageFocalY: 19, masterImageUrl: 'unneeded-original',
      } : null },
      "./customer-venue-activity": { getSavedVenueActivity: async () => new Map() },
    })[name] || {},
  });
  return { customer: client("customer"), publicReader: client("public"), queries, rows, ...exports };
}

test("saved follows survive an omitted embedded profile and use the approved discovery projection", async () => {
  const f = savedFixture();
  const saved = await f.getCustomerSavedItems(f.customer, "signed-in-customer", f.publicReader);
  assert.equal(saved.follows.length, 6, "A missing profile must not erase its saved follow");
  assert.deepEqual(Array.from(saved.follows.slice(0, 3), follow => follow.dancer.stageName), ["one", "two", "three"]);
  assert.deepEqual(Array.from(saved.follows.slice(0, 3), follow => follow.dancer.identityVerified), [true, false, false]);
  assert.doesNotMatch(JSON.stringify(saved), /owner-|user_id/);
  assert.ok(saved.follows.slice(3).every(follow => follow.dancer === null), "Private, disabled and unapproved profile details stay hidden");
  const publicQuery = f.queries.find(query => query.kind === "public" && query.table === "dancer_profiles");
  for (const [key, value] of [["status", "approved"], ["verification_status", "approved"], ["is_public", true], ["disabled_at", null]]) {
    assert.ok(publicQuery.filters.some(filter => filter[0] === key && filter[1] === value));
  }
  assert.ok(!publicQuery.fields.includes("real_name"));
  assert.match(publicQuery.fields, /\buser_id\b/);
  assert.ok(!publicQuery.filters.some(([key]) => key === "venue_approved_at"), "Approved discovery profiles do not require a club check-in to stay followed");
});

test("the guest read keeps the primary portrait separate from a dedicated profile crop", async () => {
  const f = savedFixture();
  f.rows[0].dancer_photos = [
    { storage_path: 'unapproved', review_status: 'pending', is_primary: true },
    { storage_path: 'portrait', review_status: 'approved', is_primary: true },
  ];
  f.rows[0].avatar_storage_path = 'avatar';
  f.rows[1].dancer_photos = [{ storage_path: 'primary-only', review_status: 'approved' }];
  f.rows[2].avatar_storage_path = 'avatar-only';
  const { follows } = await f.getCustomerSavedItems(f.customer, 'signed-in-customer', f.publicReader);
  const [both, primary, avatar] = follows.map(row => row.dancer);
  assert.equal(both.imageUrl, 'https://example.invalid/portrait');
  assert.equal(both.avatar.imageUrl, 'https://example.invalid/avatar');
  assert.equal(both.avatar.imageSrcSet, 'https://example.invalid/avatar 96w');
  assert.deepEqual([both.avatar.imageFocalX, both.avatar.imageFocalY], [36, 19]);
  assert.equal(primary.imageUrl, 'https://example.invalid/primary-only');
  assert.equal(avatar.imageUrl, 'https://example.invalid/avatar-only');
  assert.equal(primary.avatar, null);
  assert.equal(avatar.avatar, null);
  assert.doesNotMatch(JSON.stringify(follows), /unapproved|unneeded-original|avatar_storage_path/);
});

function extract(start, end) {
  const first = home.indexOf(start), last = home.indexOf(end, first + start.length);
  assert.ok(first >= 0 && last > first);
  return home.slice(first, last);
}
function homeFixture() {
  const city = "Las Vegas";
  const context = createDiscoveryContext({
    followedDancerIds: new Set(), followedByCity: { [city]: [] },
    markets: { [city]: { dancers: [], venues: [] } },
    clearLiveProfileActionCollections() { context.followedDancerIds.clear(); context.followedByCity[city] = []; },
    enableProfileNotifications() {}, disableProfileNotifications() {}, syncOpenProfileFollowButton() {},
    goingTonightSavedByProfile: {}, goingTonightByProfile: {},
    mergeAuthenticatedDancerIntoDiscovery: (_city, dancers) => dancers,
    mapLiveDancer: row => ({ ...row, name: row.stageName }),
    mapLiveVenue: row => row, venuePreviewRequested: () => false,
    dedupePublicVenues: rows => rows, isApprovedPublicProfile: () => true,
    followedVenuesByCity: {},
  });
  vm.runInContext([
    extract("    function savedIdentity(", "    function applyLiveCustomerSaved("),
    extract("    function isFollowingProfile(", "    function isFavoritedProfile("),
    extract("    function applyLiveMarket(", "    const LIVE_JSON_REQUEST_TIMEOUT_MS"),
  ].join("\n"), context);
  return { context, city };
}

for (const savedFirst of [true, false]) test("follow restoration works when " + (savedFirst ? "saved IDs" : "discovery") + " arrive first", () => {
  const { context, city } = homeFixture();
  const dancers = [{ id: "one", stageName: "One" }, { id: "two", stageName: "Two" }];
  const saved = { follows: dancers.map(row => ({ dancerId: row.id, dancer: null, notificationsEnabled: true })) };
  if (savedFirst) context.applyLiveProfileActions(saved);
  context.applyLiveMarket(city, dancers, [], []);
  if (!savedFirst) context.applyLiveProfileActions(saved);
  assert.equal(context.isFollowingProfile(city, "One"), true);
  assert.equal(context.isFollowingProfile(city, "Two"), true);
  assert.deepEqual(Array.from(context.followedByCity[city]), ["one", "two"]);
  context.applyLiveMarket(city, [{ id: "one", stageName: "New Name" }, dancers[1]], [], []);
  assert.equal(context.isFollowingProfile(city, "New Name"), true);
  context.setProfileFollowed(city, "Two", false);
  context.applyLiveMarket(city, [{ id: "one", stageName: "New Name" }, dancers[1]], [], []);
  assert.equal(context.isFollowingProfile(city, "Two"), false);
  assert.equal(context.isFollowingProfile(city, "New Name"), true);
});

test("saved IDs cannot follow a different dancer with the same display name", () => {
  const { context, city } = homeFixture();
  context.applyLiveMarket(city, [{ id: "different", stageName: "Same Name" }], [], []);
  context.applyLiveProfileActions({ follows: [{ dancerId: "original", dancer: { id: "original", stageName: "Same Name", city } }] });
  assert.equal(context.isFollowingProfile(city, "Same Name"), false);
});

function createDiscoveryContext(values) {
  const context = vm.createContext({ ALL_CITIES: "All cities", allCitiesMarket: { dancers: [], venues: [] }, ...values });
  const start = home.indexOf("    function discoveryMarket(");
  const end = home.indexOf("    const citySelect =", start);
  vm.runInContext(home.slice(start, end), context);
  return context;
}
