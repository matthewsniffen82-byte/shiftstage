import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";

const [shiftRoute, dashboard, liveApp, migration] = await Promise.all([
  readFile(new URL("../app/api/dancer/shifts/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerShiftsPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608090002_require_shift_venue_affiliation.sql", import.meta.url), "utf8"),
]);

test("the dancer shift API scopes check-in history to the signed-in dancer and exposes no posting venues", () => {
  assert.match(shiftRoute, /getOwnDancerProfile\(admin, user\.id\)/);
  assert.match(shiftRoute, /\.eq\("user_id", userId\)/);
  assert.match(shiftRoute, /\.eq\("dancer_id", dancer\.id\)[\s\S]*?\.not\("checked_in_at", "is", null\)/);
  assert.match(shiftRoute, /return noStoreJson\(\{ ok: true, shifts:[\s\S]*?venues: \[\] \}\)/);
});

test("even a signed-in dancer cannot post, move or delete a shift through retired scheduling", async () => {
  const routes = {}, authenticated = [];
  const imports = {
    "next/server": { NextResponse: Response },
    "@/src/lib/supabase/request": { createRequestSupabaseContext: async (request, options) => {
      authenticated.push([request.method, options.role]);
    } },
  };
  vm.runInNewContext(ts.transpileModule(shiftRoute, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports: routes, require: name => imports[name] || {} });
  for (const method of ["POST", "PATCH", "DELETE"]) {
    const response = await routes[method](new Request("https://example.invalid/api/dancer/shifts", { method }));
    assert.deepEqual(authenticated.pop(), [method, "dancer"]);
    assert.equal(response.status, 410);
    assert.match(response.headers.get("cache-control"), /private, no-store/);
    assert.equal((await response.json()).code, "upcoming_shifts_retired");
  }
});

test("legacy venue selectors remain affiliation-only and the shell directs posting to the dashboard", () => {
  assert.match(dashboard, /const approvedVenues = Array\.isArray\(data\.venues\) \? data\.venues : \[\]/);
  assert.doesNotMatch(dashboard, /api\/public\/venues/);
  assert.match(dashboard, /No tap-approved clubs/);
  assert.match(dashboard, /Tap a club&apos;s official dancer check-in tag/);
  assert.match(liveApp, /function approvedDancerShiftVenues\(\)[\s\S]*?affiliation\?\.status !== "active"[\s\S]*?affiliation\?\.revokedAt/);
  assert.match(liveApp, /approvedVenues\.map\(\(venue\) => `<option value="\$\{escapeHtml\(venue\.id\)\}"/);
  assert.match(liveApp, /id="shiftPostForm" hidden inert/);
  assert.match(liveApp, /function postVerifiedShift\(\) \{\s*openUnifiedDashboard\("dancer", "dancer-schedule"\);\s*\}/);
});

test("Postgres rejects posted shifts without an active approved affiliation", () => {
  assert.match(migration, /create or replace function public\.enforce_active_affiliation_for_posted_shift/);
  assert.match(migration, /affiliation\.dancer_id = new\.dancer_id/);
  assert.match(migration, /affiliation\.venue_id = new\.venue_id/);
  assert.match(migration, /affiliation\.status = 'active'/);
  assert.match(migration, /affiliation\.revoked_at is null/);
  assert.match(migration, /venue\.is_active = true/);
  assert.match(migration, /before insert or update on public\.shifts/);
});
