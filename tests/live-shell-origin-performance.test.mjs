import assert from "node:assert/strict";
import test from "node:test";
import { liveShellRoute } from "./helpers/live-shell-route.mjs";
import { readFileSync } from "node:fs";
import { externalizeLiveShellAppScript } from "../src/lib/dancr/live-shell-script.mjs";
import { externalizeLiveShellStyles } from "../src/lib/dancr/live-shell-styles.mjs";
import { LIVE_SHELL_SCRIPT_SHA256 } from "../src/generated/live-shell-script-version.mjs";

test("the production document is the exact externalized source for this release", () => {
  const source = readFileSync("outputs/index.html", "utf8").replace(/\r\n?/g, "\n");
  const doc = readFileSync("outputs/live-shell-document.html", "utf8");
  assert.equal(doc, externalizeLiveShellStyles(externalizeLiveShellAppScript(source, "/live-shell.js?v=" + LIVE_SHELL_SCRIPT_SHA256)));
  assert.ok(Buffer.byteLength(doc) < 200_000);
});

test("concurrent origin requests share one production artifact render with independent response bodies", async () => {
  const f = liveShellRoute();
  const responses = await Promise.all([f.route.GET(), f.route.GET(), f.route.GET()]);
  const bodies = await Promise.all(responses.map(response => response.text()));
  assert.deepEqual(f.reads, ['outputs/live-shell-document.html'], 'only the prebuilt document is read');
  assert.ok(bodies[0].length > 100000);
  assert.equal(bodies[0], bodies[1]); assert.equal(bodies[0], bodies[2]);
  const fresh = await liveShellRoute().route.GET();
  assert.equal(bodies[0], await fresh.text(), "cached output equals a fresh route render");
  for (const response of responses) {
    assert.deepEqual([...response.headers], [...fresh.headers]);
    assert.match(response.headers.get("content-security-policy"), /'sha256-/);
    assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
    assert.equal(response.headers.get("cdn-cache-control"), null, "do not override the site-lock middleware's no-store policy");
    assert.equal(response.headers.get("vercel-cdn-cache-control"), null);
  }
  const later = await f.route.GET();
  assert.equal(await later.text(), bodies[0]); assert.equal(f.reads.length, 1);
});

test("failed artifact reads reject the request and do not poison subsequent requests", async () => {
  const f = liveShellRoute({ failures: 1 });
  await assert.rejects(f.route.GET(), /Synthetic artifact read failure/);
  const response = await f.route.GET();
  assert.equal(response.status, 200); assert.match(await response.text(), /<body/);
  assert.equal(f.reads.length, 2);
});

test("development reads the live source for every request", async () => {
  const f = liveShellRoute({ production: false });
  await (await f.route.GET()).text(); await (await f.route.GET()).text();
  assert.deepEqual(f.reads, ["outputs/index.html", "outputs/index.html"]);
});
