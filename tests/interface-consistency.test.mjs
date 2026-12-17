import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";
import ts from "typescript";
import { formatEventTime, formatUpdatedTime } from "../src/lib/dancr/display-time.ts";
import * as markets from "../src/lib/dancr/markets.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("event times show club-local days and DST offsets without labelling an unscheduled wall time UTC", () => {
  const zone = "America/Los_Angeles";
  assert.equal(formatEventTime("2026-12-17T04:30:00Z", zone), "Dec 16, 2026 · 8:30 PM PST");
  assert.equal(formatEventTime("2026-11-01T08:30:00Z", zone), "Nov 1, 2026 · 1:30 AM PDT");
  assert.equal(formatEventTime("2026-11-01T09:30:00Z", zone), "Nov 1, 2026 · 1:30 AM PST");
  assert.equal(formatEventTime("2026-12-16T20:30Z", "UTC", false), "Dec 16, 2026 · 8:30 PM");
  assert.equal(formatEventTime("2026-12-16T20:30Z", "invalid"), "Dec 16, 2026 · 8:30 PM UTC");
  assert.equal(formatEventTime("invalid", zone), "Time unavailable");
});

test("update labels stay relative within a day and tolerate small clock differences", () => {
  const now = Date.parse("2026-12-17T12:00Z");
  for (const [age, label] of [[-1, "just now"], [0.99, "just now"], [1, "1 min ago"], [59, "59 min ago"], [60, "1 hr ago"], [128, "2 hr ago"]]) {
    assert.equal(formatUpdatedTime(now - age * 60000, now), "Updated " + label);
  }
  assert.match(formatUpdatedTime(now - 86400000, now), /^Updated Dec .*2026$/);
});

function counts({ failRoster = false, failClubs = false } = {}) {
  const filters = [], reads = [];
  const clubQuery = {
    select(fields, options) {
      assert.equal(fields, "id");
      assert.equal(options.head, true);
      assert.equal(options.count, "exact");
      return this;
    },
    eq(key, value) { filters.push([key, value]); return this; },
    then(resolve) { resolve({ count: 0, error: failClubs ? new Error("unavailable") : null }); },
  };
  const modules = {
    "next/server": { NextResponse: { json: body => body } },
    "@/src/lib/api": { apiError: error => { throw error; } },
    "@/src/lib/dancr/public-cache-policy": {},
    "@/src/lib/dancr/markets": markets,
    "@/src/lib/dancr/tv": { getPublicMyDancrTvVideoCount: async () => ({ approvedVideoCount: 8, latestPublishedAt: null }) },
    "@/src/lib/supabase/admin": { createAdminSupabaseClient: () => ({ from(table) { assert.equal(table, "venues"); return clubQuery; } }) },
    "@/src/lib/dancr/directory-candidates": { getDirectoryCandidates: async (_, city) => {
      reads.push(city);
      if (failRoster) throw Error("unavailable");
      return [{}, {}, {}];
    } },
    "@/src/lib/dancr/discovery-service": { directoryStatusCounts: () => ({ now: 2, not_now: 1 }) },
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read("app/api/public/tv/count/route.ts"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, URL, require: name => modules[name] });
  return { get: query => exports.GET({ url: "https://example.invalid/count?" + query }), filters, reads };
}

test("standalone navigation uses the working count and active, listed clubs in the same market", async () => {
  const { get, filters, reads } = counts();
  const result = await get("nav=1&city=miami");
  assert.deepEqual([result.workingCount, result.approvedVideoCount, result.clubCount], [2, 8, 0]);
  assert.deepEqual(reads, ["Miami"]);
  assert.deepEqual(filters, [["is_active", true], ["has_active_club_deal", true], ["city", "Miami"]]);
});

test("TV-only and venue-specific polls skip directory reads, and unavailable totals never show zero", async () => {
  const { get, filters, reads } = counts();
  for (const query of ["city=Atlanta", "city=Unknown&nav=1", "nav=1&venue=12345678-1234-4234-8234-123456789123"]) {
    assert.equal((await get(query)).workingCount, undefined);
  }
  assert.equal(filters.length + reads.length, 0);
  const failed = counts({ failRoster: true, failClubs: true });
  const result = await failed.get("nav=1&city=All+cities");
  assert.equal(result.approvedVideoCount, 8);
  assert.equal(result.workingCount, null);
  assert.equal(result.clubCount, null);
  assert.ok(!failed.filters.some(([key]) => key === "city"));
});

test("roles share badge colors, switch sizes and labeled dismissal controls", () => {
  const css = postcss.parse(read("app/components/dashboard-consistency.css"));
  const rules = new Map();
  css.walkRules(rule => rules.set(rule.selector, rule));
  for (const [state, token] of [["pending", "waiting"], ["confirmed", "live"], ["declined", "error"]]) {
    const badge = [...rules.values()].find(rule => rule.selector.startsWith('[data-request-status="' + state + '"]'));
    assert.equal(badge.first.value, "var(--dash-" + token + ")");
  }
  const track = [...rules.values()].find(rule => rule.selector.includes(".customer-switch-track"));
  assert.match(track.selector, /venue-switch-track.*dancer-switch-track/);
  assert.match(track.toString(), /width: 36px[\s\S]*height: 20px/);
  for (const file of ["dashboard/DancerMediaEditor", "dashboard/DancerVideoPreviews", "dashboard/DancerRequestDialog", "internal/InternalRoster", "dashboard/VenueVipPanel"]) {
    assert.match(read("app/" + file + ".tsx"), /data-close-control="" aria-label="Close [^"]+"[^\n]*<svg/);
  }
});
