import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [client, route, operations, liveApp] = await Promise.all([
  readFile(new URL("../app/admin/AdminClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/admin/operations/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/admin-operations.ts", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
]);

test("operations endpoint requires a real authenticated admin", () => {
  assert.match(route, /createRequestSupabaseContext\(request\)/);
  assert.match(route, /await requireAdmin\(client, user\.id\)/);
  assert.match(route, /getAdminOperationsCenter\(createAdminSupabaseClient\(\)\)/);
});

test("operations center is backed by production queues and audit records", () => {
  for (const table of [
    "dancer_profiles",
    "admin_media_workspace",
    "mydancr_tv_videos",
    "dancer_media_batches",
    "content_reports",
    "dmca_cases",
    "support_threads",
    "shifts",
    "qr_redemptions",
    "admin_actions",
    "app_users",
  ]) {
    assert.match(operations, new RegExp(`from\\(\\"${table}\\"\\)`));
  }
  assert.doesNotMatch(operations, /deal_revenue_events|commission_events|club_invoices/);
  assert.match(operations, /warnings/);
  assert.doesNotMatch(operations, /mock|sample data|placeholder/i);
});

test("admin UI provides the complete mobile operations workspace", () => {
  for (const workspace of ["home", "approvals", "people", "clubs", "money", "more"]) {
    assert.match(client, new RegExp(`\\"${workspace}\\"`));
  }
  assert.match(client, /const ADMIN_WORKSPACES/);
  assert.match(client, /function adminSectionsForWorkspace/);
  assert.match(client, /function loadWorkspaceData/);
  assert.match(client, /completedWorkspaces\.current\[nextWorkspace\]/);
  assert.match(client, /<AdminWorkspaceLoadingState workspace=\{workspace\}/);
  assert.match(client, /title="People"/);
  assert.match(client, /title="Clubs"/);
  assert.match(client, /<WorkspaceHeader\s+title="Club subscriptions"/);
  assert.match(client, /title="Tools"/);
  assert.match(client, /Needs attention/);
  assert.match(client, /Live operations/);
  assert.match(client, /Club subscriptions/);
  assert.match(client, /Growth & engagement/);
  assert.match(client, /Recent admin activity/);
  assert.match(client, /Dancers, guests, clubs & admins/);
  assert.match(client, /Platform health/);
  assert.match(client, /admin-workspace-nav/);
  assert.match(client, /@media \(max-width: 680px\)/);
});

test("real in-app admin dashboard exposes live operations and full command center", () => {
  assert.match(liveApp, /getAuthenticatedJson\("\/api\/admin\/operations"\)/);
  assert.match(liveApp, /id="adminOperationsSummary"/);
  assert.match(liveApp, /function renderAdminOperationsSummary\(\)/);
  assert.match(liveApp, />Open full operations center<\/a>/);
});
