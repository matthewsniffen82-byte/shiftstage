// Isolated fixture only. No connection string, external data, or network access.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const migrations = new URL("../supabase/migrations/", import.meta.url);
const name = readdirSync(migrations).find(file => file.endsWith("_reliable_site_notifications.sql"));
const sql = readFileSync(new URL(name, migrations), "utf8");
const inventory = async db => {
  const rows = async sql => (await db.query(sql)).rows;
  return {
    columns: await rows("select table_name,column_name,data_type,is_nullable from information_schema.columns where table_schema='public' order by 1,2"),
    indexes: await rows("select indexdef from pg_indexes where schemaname='public' order by 1"),
    triggers: await rows("select trigger_name,event_manipulation from information_schema.triggers where trigger_schema='public' order by 1,2"),
    jobs: await rows("select job_key,kind,payload from site_delivery_jobs order by job_key"),
    objects: await rows("select path, digest from media_manifest order by path"),
  };
};
const verifyMedia = (inventory, files) => {
  assert.equal(files.size, inventory.objects.length, "Incomplete media inventory");
  for (const {path,digest} of inventory.objects) {
    assert.ok(files.has(path), "Missing media");
    assert.equal(sha(files.get(path)), digest, "Media digest mismatch");
  }
};

const db = new PGlite();
const files = new Map([["sample/portrait", Buffer.from("synthetic portrait")], ["sample/clip", Buffer.from([0,1,2,255])]]);
let snapshot, expected;
try {
  await db.exec(`create role service_role bypassrls; create role anon; create role authenticated;
    create table media_manifest(path text primary key, digest text);
    create table shifts(id uuid primary key, shift_source text, checked_in_at timestamptz,checked_out_at timestamptz,status text);
    create table dancer_shift_channels(shift_id uuid primary key,visibility text);
    create table notifications(id uuid primary key,payload jsonb);`);
  await db.exec(sql);
  await db.exec(`insert into shifts values(gen_random_uuid(),'nfc',now(),null,'posted');
    insert into dancer_shift_channels select id,'both' from shifts;
    insert into notifications values(gen_random_uuid(),'{"kind":"followed_dancer_working_now","queuedDelivery":true}');`);
  for (const [path,bytes] of files) await db.query("insert into media_manifest values($1,$2)",[path,sha(bytes)]);
  expected = await inventory(db);
  assert.equal(expected.jobs.length,3);
  snapshot = await db.dumpDataDir("none");
} finally { await db.close(); }

const start = performance.now();
const restored = new PGlite({ loadDataDir: snapshot });
try {
  const actual = await inventory(restored);
  assert.deepEqual(actual, expected);
  const recovered = structuredClone(files);
  verifyMedia(actual, recovered);
  recovered.set("sample/clip", Buffer.from("corrupt"));
  assert.throws(() => verifyMedia(actual, recovered), /digest mismatch/);
  recovered.delete("sample/clip");
  assert.throws(() => verifyMedia(actual, recovered), /Incomplete media inventory/);
  assert.equal((await restored.query("select * from claim_site_delivery_jobs(3)")).rows.length,3);
  console.log(JSON.stringify({ scope:"synthetic outbox and media", migration:name, sqlSha256:sha(sql),
    verifiedJobs:actual.jobs.length, verifiedFiles:files.size, corruptionDetected:true, missingDetected:true,
    restoreAndVerifyMs:Math.round(performance.now()-start) }));
} finally { await restored.close(); }
