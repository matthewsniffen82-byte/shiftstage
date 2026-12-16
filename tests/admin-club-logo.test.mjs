import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";

const venueId = "a1230000-0000-4111-8000-000000000001";
const venue = { id: venueId, logoStoragePath: null, logoImageUrl: null, logoUpdatedAt: null };
const review = { id: "logo-a", version: "2026-12-15T08:00:00.012345Z" };
const pending = { ...review, previewUrl: "signed:logo" };
const path = `admin/venue-logo/${venueId}/logo.png`;
const context = { venueId, kind: "logo", expectedPath: null, expectedUpdatedAt: null };
const row = { id: review.id, updated_at: review.version, decision: "review", status: "pending_review", user_id: "admin", temporary_storage_path: path, venue_media_context: context };
const compile = file => ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const route = compile("app/api/admin/venues/media/route.ts");
const editor = compile("app/admin/AdminClubLogo.tsx");

function load(code, deps, globals = {}) {
  const exports = {};
  vm.runInNewContext(code, { exports, URL, AbortController, Error, ...globals, require: name => deps[name] || {} });
  return exports;
}

async function readPending(record, { allowed = true, id = venueId } = {}) {
  const calls = [], filters = {};
  const db = { from(table) {
    calls.push(table);
    return {
      select() { return this; }, eq(key, value) { filters[key] = value; return this; },
      order() { return this; }, limit(n) { assert.equal(n, 1); return this; },
      async maybeSingle() { return { data: record }; },
    };
  } };
  const { GET } = load(route, {
    "next/server": { NextResponse: { json: (data, options) => ({ ...options, data }) } },
    "@/src/lib/api": { apiError: error => ({ error }) },
    "@/src/lib/supabase/request": { createRequestSupabaseContext: async () => ({ user: { id: "admin" } }) },
    "@/src/lib/dancr/admin": { requireAdmin: async () => { if (!allowed) throw Error("Denied"); } },
    "@/src/lib/supabase/admin": { createAdminSupabaseClient: () => db },
    "@/src/lib/dancr/venue": { getVenueById: async () => venue },
    "@/src/lib/dancr/image-moderation": { MODERATION_REVIEW_BUCKET: "private" },
    "@/src/lib/dancr/signed-preview": { signedPreviewUrl: async (_, bucket, file) => {
      calls.push([bucket, file]); return pending.previewUrl;
    } },
  });
  const result = await GET({ url: "https://test.invalid/api/admin/venues/media?venueId=" + id });
  return { ...result, calls, filters };
}

test("the club editor can recover the existing private logo without publishing it", async () => {
  const result = await readPending(row);
  assert.deepEqual(result.calls, ["image_moderation_records", ["private", path]]);
  assert.deepEqual(result.filters, { upload_context: "venue_logo", "venue_media_context->>venueId": venueId });
  assert.equal(result.headers["cache-control"], "private, no-store");
  assert.deepEqual({ ...result.data.pending }, pending);
  assert.equal(result.data.venue.logoImageUrl, null);
  assert.equal(JSON.stringify(result.data).includes("temporary_storage_path"), false);
});

test("read access, club, prior version and private image path are checked before signing", async () => {
  assert.deepEqual((await readPending(row, { allowed: false })).calls, []);
  assert.equal((await readPending(row, { id: "invalid" })).status, 400);
  for (const record of [null, { ...row, temporary_storage_path: "another/file" },
    { ...row, decision: "approved" }, { ...row, status: "rejected" },
    ...[{ venueId: "other" }, { kind: "cover" }, { expectedPath: "old" }, { expectedUpdatedAt: review.version }]
      .map(override => ({ ...row, venue_media_context: { ...context, ...override } }))]) {
    const result = await readPending(record);
    assert.deepEqual(result.calls, ["image_moderation_records"]);
    assert.equal(result.data.pending, null);
  }
});

test("approval targets only the previewed version and requires the matching published logo", async () => {
  const record = { id: review.id, upload_context: "venue_logo", venue_media_context: context,
    decision: "approved", status: "approved", final_storage_path: "club/new.webp" };
  const saved = { id: venueId, logoStoragePath: record.final_storage_path, logoImageUrl: "/new.webp" };
  let response = record, current = saved;
  const { approveClubLogo } = load(editor, { "./admin-session": { requestAdminJson: async (url, options) => {
    if (url.includes("?venueId=")) return { venue: current };
    assert.equal(url, "/api/admin/image-moderation");
    const { recordId, decision, version, notes } = JSON.parse(options.body);
    assert.deepEqual([recordId, decision, version], [review.id, "approved", review.version]);
    assert.match(notes, /official logo/);
    return { record: response };
  } } });
  const approve = () => approveClubLogo(venueId, review, new AbortController().signal);
  assert.equal(await approve(), saved);
  for (const override of [{ id: "other" }, { status: "pending_review" }, { decision: "rejected" },
    { venue_media_context: { venueId: "wrong" } }, { upload_context: "venue_cover" }]) {
    response = { ...record, ...override };
    await assert.rejects(approve(), /could not be confirmed/);
  }
  response = record;
  current = { ...saved, logoStoragePath: "different" };
  await assert.rejects(approve(), /saved logo changed/);
});

function logoEditor() {
  let cursor, effects, tree;
  const slots = [], saves = [], revoked = [];
  const hooks = {
    useRef(value) { return slots[cursor++] ??= { current: value }; },
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }];
    },
    useEffect(fn, deps) {
      const i = cursor++, old = slots[i];
      if (!old || deps.some((value, index) => value !== old.deps[index])) {
        effects.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; });
      }
    },
  };
  const jsx = (type, props) => ({ type, props });
  const component = load(editor, {
    react: hooks, "react/jsx-runtime": { jsx, jsxs: jsx },
    "./admin-session": { requestAdminJson: async () => ({ venue, pending }) },
  }, { URL: { createObjectURL: file => "blob:" + file.name, revokeObjectURL: value => revoked.push(value) } }).default;
  function render() {
    cursor = 0; effects = [];
    tree = component({ venueId, currentUrl: "", active: true, disabled: false,
      onSave: async (...args) => { saves.push(args); return "Logo saved."; } });
    effects.forEach(fn => fn());
    return tree;
  }
  const field = type => render().props.children.find(node => node?.type === type).props;
  const submit = async () => { render().props.onSubmit({ preventDefault() {} }); await new Promise(resolve => setImmediate(resolve)); render(); };
  render();
  return { field, submit, saves, revoked };
}

test("a previously uploaded logo requires an explicit click after preview and sends no new file", async () => {
  const f = logoEditor();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.field("img").src, pending.previewUrl);
  assert.equal(f.field("button").disabled, true);
  f.field("img").onLoad();
  assert.equal(f.field("button").children, "Approve logo");
  assert.deepEqual(f.saves, []);
  await f.submit();
  assert.deepEqual(f.saves, [[null, pending]]);
});

test("selection previews the new file, supersedes the old preview and releases the local URL", async () => {
  const f = logoEditor(), file = { name: "brand.png" };
  await new Promise(resolve => setImmediate(resolve));
  f.field("input").onChange({ currentTarget: { files: [file] } });
  assert.equal(f.field("img").src, "blob:brand.png");
  assert.deepEqual(f.saves, []);
  f.field("img").onLoad();
  assert.equal(f.field("button").children, "Approve & upload logo");
  await f.submit();
  assert.deepEqual(f.saves, [[file, "selected"]]);
  assert.deepEqual(f.revoked, ["blob:brand.png"]);
});
