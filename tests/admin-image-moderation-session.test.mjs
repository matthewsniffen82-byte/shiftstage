import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [adminDashboard, moderationRoute] = await Promise.all([
  readFile(new URL("../app/admin/AdminMediaWorkbench.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/admin/image-moderation/route.ts", import.meta.url), "utf8"),
]);

const moderationQueue = adminDashboard;

test("image moderation uses the refresh-aware role-isolated admin boundary", () => {
  assert.equal((moderationRoute.match(/const \{ client, session, user \} = await createRequestSupabaseContext\(request\)/g) || []).length, 2);
  assert.equal((moderationRoute.match(/session: session \|\| null/g) || []).length, 3);
  assert.equal((moderationQueue.match(/requestAdminJson\(/g) || []).length, 3);
  assert.doesNotMatch(moderationQueue, /readToken\(\)|fetch\([^\n]*\/api\/admin\/image-moderation/);
});

test("the active review workbench aborts requests and ignores old generations", () => {
  assert.match(moderationQueue, /request\.current\?\.abort\(\)/);
  assert.match(moderationQueue, /signal: controller\.signal/);
  assert.match(moderationQueue, /controller\.signal\.aborted \|\| version !== generation\.current/);
  assert.match(moderationQueue, /setError\(e instanceof Error \? e\.message/);
  assert.match(moderationQueue, /finally .*setLoading\(false\)/);
});

test("image moderation decisions are abortable and serialized", () => {
  assert.match(moderationQueue, /if \(action\.current \|\| item\.stage !== "staff"/);
  assert.match(moderationQueue, /action\.current = controller/);
  assert.match(moderationQueue, /action\.current\?\.abort\(\)/);
  assert.match(moderationQueue, /receipt\?\.id !== item\.id/);
});
