import test from "node:test";
import assert from "node:assert/strict";
import { collectionPages } from "../src/lib/dancr/collection-pages.ts";

function fixture(size, mutate = () => {}, cap = 200) {
  const ids = Array.from({ length: size }, (_, i) => i + 1);
  let calls = 0;
  const load = () => collectionPages(async (from, to, options) => {
    mutate(ids, ++calls);
    return {
      data: ids.slice(from, Math.min(from + cap, to + 1)).map(id => ({ id, revision: calls })),
      count: options.count ? ids.length : null,
      error: null,
    };
  }, row => row.id);
  return { load, ids, calls: () => calls };
}

for (const size of [0, 1, 199, 200, 201, 400, 401]) {
  test("stable collection with " + size + " items returns the latest rows in order", async () => {
    const f = fixture(size);
    const rows = await f.load();
    assert.deepEqual(rows.map(row => row.id), f.ids);
    if (size <= 200) assert.equal(f.calls(), 1);
    else assert.ok(rows[0].revision > Math.ceil(size / 200));
  });
}

for (const [name, mutate] of [
  ["insert at head", ids => ids.unshift(0)],
  ["delete at head", ids => ids.shift()],
  ["count-preserving insertion", ids => { ids.unshift(0); ids.pop(); }],
  ["count-preserving deletion", ids => { ids.shift(); ids.push(202); }],
  ["reorder first page", ids => { [ids[1], ids[2]] = [ids[2], ids[1]]; }],
]) {
  test(name + " during pagination fails closed and a fresh retry succeeds", async () => {
    const f = fixture(201, (ids, call) => { if (call === 2) mutate(ids); });
    await assert.rejects(f.load(), /changed while loading/);
    assert.deepEqual((await f.load()).map(row => row.id), f.ids);
  });
}

test("server-side row limits preserve stable identities", async () => {
  const f = fixture(201, undefined, 35);
  assert.deepEqual((await f.load()).map(row => row.id), f.ids);
});

test("verification failures never return a partial list", async () => {
  const f = fixture(201, (_, call) => { if (call === 4) throw Error("offline"); });
  await assert.rejects(f.load(), /offline/);
});
