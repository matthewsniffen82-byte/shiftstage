// Never accepts a connection string. The managed schemas here are structural fixtures only.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { schemaReplayPlan } from "./lib/schema-replay-plan.mjs";

const plan = await schemaReplayPlan(process.cwd());
const db = new PGlite({ extensions: { pgcrypto } });
let file = "managed schema fixtures";
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create role supabase_admin; create role supabase_auth_admin; create role supabase_storage_admin;
    create schema auth; create schema storage; create schema extensions;
    create extension pgcrypto with schema extensions;
    set search_path=public,extensions;
    create table auth.users(id uuid primary key,email text,encrypted_password text,banned_until timestamptz,deleted_at timestamptz,email_confirmed_at timestamptz,raw_user_meta_data jsonb,raw_app_meta_data jsonb,created_at timestamptz);
    create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz,factor_id uuid,aal text);
    create table auth.mfa_factors(id uuid primary key,user_id uuid,status text,factor_type text);
    create function auth.uid() returns uuid language sql stable as 'select null::uuid';
    create function auth.role() returns text language sql stable as 'select current_user::text';
    create function auth.jwt() returns jsonb language sql stable as 'select null::jsonb';
    create table storage.objects(id uuid primary key,bucket_id text,name text,owner uuid,metadata jsonb,created_at timestamptz,updated_at timestamptz);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
  `);
  for (file of ["baselines/" + plan.baseline, ...plan.forwardMigrations.map(name => "migrations/" + name)]) {
    await db.exec(await readFile("supabase/" + file, "utf8"));
  }
  const { rows: [catalog] } = await db.query(`select
    (select count(*) from pg_class where relnamespace='public'::regnamespace and relkind in ('r','v')) as relations,
    (select count(*) from pg_proc where pronamespace='public'::regnamespace) as routines,
    (select count(*) from pg_constraint where connamespace='public'::regnamespace and contype='f') as foreign_keys,
    (select count(*) from pg_policies where schemaname='public') as policies,
    (select md5(string_agg(md5(btrim(replace(prosrc,chr(13),''))),'' order by md5(btrim(replace(prosrc,chr(13),'')) ) collate "C")) from pg_proc where pronamespace='public'::regnamespace) as body_hash,
    (select md5(string_agg(md5(table_name||column_name||udt_name||is_nullable),'' order by table_name collate "C",column_name collate "C")) from information_schema.columns where table_schema='public') as column_hash`);
  assert.ok(catalog.relations > 0 && catalog.policies > 0);
  // Explicit historical comparison, separate from replaying future migrations.
  if (process.argv.includes("--verify-snapshot")) {
    assert.equal(plan.forwardMigrations.length, 198);
    assert.deepEqual(catalog, {
      relations: 191, routines: 421, foreign_keys: 368, policies: 325,
      body_hash: "3ea2768d050b76d5b5e57938aef27995", column_hash: "298eb19db8180c0044595ebabe29839f",
    });
  }
  console.log({ forward: plan.forwardMigrations.length, catalog });
} catch (error) {
  console.error(file, error.message, error.detail, error.where, error.query?.slice(Math.max(0, Number(error.position)-80),Number(error.position)+80));
  process.exitCode = 1;
} finally {
  await db.close();
}
