import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import reporter from "../scripts/lib/regression-reporter.mjs";

const ledger = JSON.parse(readFileSync(new URL("../docs/release/phase-5-open-tests.json", import.meta.url)));

test("each recorded regression references one distinct assertion in the repository", () => {
  const ids = new Set();
  const names = new Set();
  for (const { id, file, title } of ledger) {
    assert.match(id, /^F\d+$/);
    assert.match(file, /^tests\/[\w-]+\.test\.mjs$/);
    assert.ok(readFileSync(file, "utf8").length);
    ids.add(id);
    names.add(JSON.stringify([file, title]));
  }
  assert.equal(ids.size, ledger.length);
  assert.equal(names.size, ledger.length);
});

test("the reporter distinguishes known assertions from new failures and runtime errors", async () => {
  const { id, file, title } = ledger[0];
  const failure = (name, code) => ({
    type: "test:fail", data: { file: resolve(file), name, line: 1, details: { error: { cause: { code } } } },
  });
  const events = [
    { type: "test:pass", data: {} },
    failure(title, "ERR_ASSERTION"),
    failure(title, "ERR_MODULE_NOT_FOUND"),
    failure("different case", "ERR_ASSERTION"),
  ];
  const rows = await Array.fromAsync(reporter(events));
  assert.equal(rows.length, 4);
  assert.ok(rows[0].startsWith(id + " "));
  assert.ok(rows[1].startsWith("UNCLASSIFIED "));
  assert.ok(rows[2].startsWith("UNCLASSIFIED "));
  assert.match(rows[3], /1 previously recorded, 2 unclassified/);
});
