import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";

const [dashboardSource, liveShellSource] = await Promise.all([
  readFile(new URL("../app/dashboard/DancerShiftManager.tsx", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
]);

function sourceBetween(source, start, end) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `Missing source start: ${start}`);
  assert.notEqual(endIndex, -1, `Missing source end: ${end}`);
  return source.slice(startIndex, endIndex);
}

test("ending Working Now updates only the selected shift before reconciling with the server", () => {
  const flow = sourceBetween(dashboardSource, "async function endWorkingNow()", "<article className=");
  assert.match(flow, /if \(!activeShift\?\.id \|\| actionPendingRef\.current\) return;/);
  assert.match(flow, /loadAbortRef\.current\?\.abort\(\)/);
  assert.match(flow, /method: "DELETE"[\s\S]*?shiftId: activeShift\.id/);
  assert.match(flow, /setShifts\(current => current\.map\(shift => shift\.id === activeShift\.id \? .*checked_out_at: .* : shift\)\)[\s\S]*?await load\(\)/);
  assert.match(flow, /finally \{[\s\S]*actionPendingRef\.current = false/);
  assert.match(dashboardSource, /role="status" aria-live="polite"/);
});

test("compatibility dashboard keeps the shift manager mounted while deletion is pending", () => {
  const deleteFlow = sourceBetween(
    liveShellSource,
    "function handleShiftManagerAction(action, trigger = null)",
    "function postVerifiedShift()",
  );

  assert.match(deleteFlow, /row\.classList\.add\("is-deleting"\)/);
  assert.match(deleteFlow, /trigger\.textContent = "Deleting\.\.\."/);
  assert.match(deleteFlow, /await patchAuthenticatedJson\("\/api\/dancer\/shifts"/);
  assert.match(deleteFlow, /if \(row\?\.isConnected && shiftList\) \{\s*row\.remove\(\)/);
  assert.match(deleteFlow, /renderDancerShiftManager\(\)/);
  assert.match(deleteFlow, /renderShiftVerificationPanel\(\)/);
  assert.doesNotMatch(deleteFlow, /renderDancerManagement\(\)/);
  assert.doesNotMatch(deleteFlow, /renderDancerSetup\(\)/);
  assert.doesNotMatch(deleteFlow, /shiftPostResult/);
  assert.match(liveShellSource, /\.shift-manager-row\.is-deleting\s*\{\s*opacity:/);
});
