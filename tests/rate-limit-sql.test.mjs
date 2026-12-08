import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("SQL: rezerwacja, RLS bez polityk, tylko secret, przesuwne 60 minut", async () => {
  const db = new PGlite();
  const user = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const migration = await readFile(new URL("../supabase/migrations/20261206_api_usage_limit.sql", import.meta.url), "utf8");
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create table public.api_usage (id bigint generated always as identity primary key,
        created_at timestamptz not null default now(), user_id uuid not null, user_email text,
        endpoint text, model text, input_tokens integer, output_tokens integer);
      alter table public.api_usage enable row level security;
      grant all on public.api_usage to service_role;
      grant select, insert on public.api_usage to authenticated;
    `);
    await db.exec(migration);
    await db.exec(migration);
    const reserve = async (id = user, limit = 2) => (await db.query("select public.reserve_api_usage($1, 'ola@example.test', '/api/agent', 'test/model', $2) result", [id, limit])).rows[0].result;
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(() => reserve(), /permission denied/);
      if (role === "authenticated") {
        assert.deepEqual((await db.query("select * from public.api_usage")).rows, []);
        await assert.rejects(() => db.query("insert into public.api_usage(user_id) values ($1)", [user]), /row-level security/);
      }
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    const results = await Promise.all(Array.from({ length: 10 }, () => reserve()));
    assert.equal(results.filter(result => result.allowed).length, 2);
    assert.ok(results.filter(result => !result.allowed).every(result => result.retry_after_seconds > 3590 && result.retry_after_seconds <= 3600));
    assert.equal((await reserve(other)).allowed, true);
    assert.equal((await db.query("select count(*)::int n from public.api_usage where user_id=$1", [user])).rows[0].n, 2);
    assert.ok((await db.query("select * from public.api_usage")).rows.every(row => row.input_tokens === 0 && row.output_tokens === 0));
    await db.query("update public.api_usage set created_at=clock_timestamp()-interval '61 minutes' where id=(select min(id) from public.api_usage where user_id=$1)", [user]);
    assert.equal((await reserve()).allowed, true);
    await db.query("update public.api_usage set created_at=clock_timestamp()-interval '59 minutes' where id=(select min(id) from public.api_usage where user_id=$1 and created_at > clock_timestamp()-interval '60 minutes')", [user]);
    const lowered = await reserve(user, 1);
    assert.equal(lowered.allowed, false);
    assert.ok(lowered.retry_after_seconds > 3590, "Po obniżeniu progu musi wygasnąć także nowszy wpis");
    await db.exec("reset role");
    assert.equal((await db.query("select count(*)::int n from pg_policies where tablename='api_usage'")).rows[0].n, 0);
  } finally { await db.close(); }
});
