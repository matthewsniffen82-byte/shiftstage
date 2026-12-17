import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import test from "node:test";
import { liveShellRoute } from "./helpers/live-shell-route.mjs";

test("opening discovery stays within the reviewed per-resource gzip budgets", async t => {
  const origin = "https://fixture.invalid";
  const response = await liveShellRoute().route.GET(new Request(origin));
  assert.equal(response.status, 200);
  const html = await response.text();
  function asset(value) {
    const url = new URL(value, origin);
    assert.equal(url.origin, origin, "review any new third-party resources");
    return readFileSync(url.pathname === "/live-shell.js" ? "outputs/live-shell-app.js" : "public" + url.pathname);
  }
  const styles = [...html.matchAll(/<link\b[^>]+>/gi)]
    .filter(([tag]) => /\brel=["']stylesheet["']/i.test(tag))
    .map(([tag]) => asset(tag.match(/\bhref=["']([^"']+)/i)[1]));
  const scripts = [...html.matchAll(/<script\b[^>]*?\ssrc=["']([^"']+)/gi)].map(match => asset(match[1]));
  // Per-file gzip, not a browser transfer or field performance measurement.
  // Leave room for small releases. Review new bundles or larger shifts explicitly.
  let total = 0;
  for (const [name, items, count, budget] of [
    ["document", [html], 1, 34_000],
    ["stylesheets", styles, 12, 228_000],
    ["scripts", scripts, 13, 247_000],
  ]) {
    const bytes = items.reduce((sum, item) => sum + gzipSync(item).length, 0);
    t.diagnostic(name + " " + items.length + " resources, " + bytes + " gzip bytes");
    assert.ok(items.length > 0 && items.length <= count, name + " inventory changed");
    assert.ok(bytes <= budget, name + " exceeds " + budget + " gzip bytes");
    total += bytes;
  }
  assert.ok(total <= 505_000, "opening assets exceed the reviewed total (" + total + " gzip bytes)");
});
