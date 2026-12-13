import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { summarizeDashboard } from "../lib/admin-dashboard.ts";
import { createSecurityDatabase } from "./fixtures/security-database.mjs";

const user = "11111111-1111-4111-8111-111111111111";
const admin = "22222222-2222-4222-8222-222222222222";

test("Panel administratora: statystyki i historia zmian w PostgreSQL", async t => {
  const migration = await readFile(new URL("../supabase/migrations/20261213_admin_panel.sql", import.meta.url), "utf8");
  const periods = await readFile(new URL("../supabase/migrations/20261214_admin_dashboard_periods.sql", import.meta.url), "utf8");
  const check = await readFile(new URL("../supabase/check_admin_dashboard.sql", import.meta.url), "utf8");
  assert.ok((await readFile(new URL("../baza.sql", import.meta.url), "utf8")).endsWith(periods));
  const db = await createSecurityDatabase();
  const dashboard = async () => (await db.query("select public.admin_dashboard() as result")).rows[0].result;
  const report = async n => (await db.query("select public.admin_dashboard($1::integer) as result", [n])).rows[0].result;
  const stats = async () => (await db.query("select public.admin_user_stats() as result")).rows[0].result;
  const security = async () => (await db.query("select public.security_dashboard(3000) as result")).rows[0].result;
  try {
    await db.exec(`
      create schema auth;
      create table auth.users(id uuid primary key, created_at timestamptz not null, deleted_at timestamptz);
      create table public.conversations(user_id uuid, created_at timestamptz not null);
      alter table public.conversations enable row level security;
      alter default privileges in schema public grant execute on functions to anon, authenticated;
    `);
    await db.exec(migration);
    await db.exec(migration);
    await db.exec(periods);
    await db.exec(periods);

    await t.test("RPC dostępne tylko serwerowi, bez nadawania praw do tabel prywatnych", async () => {
      for (const role of ["anon", "authenticated"]) {
        await db.exec(`set role ${role}`);
        for (const call of [dashboard, () => report(7), () => report(30), stats, security]) await assert.rejects(call, /permission denied/);
        await assert.rejects(() => db.query("select * from public.api_usage"), /permission denied/);
        await assert.rejects(() => db.query("select target_email from public.security_events"), /permission denied/);
      }
      await db.exec("set role service_role");
      await assert.rejects(() => db.query("select * from public.conversations"), /permission denied/);
      await assert.rejects(() => db.query("select * from auth.users"), /permission denied/);
      for (const n of [null, 0, 8, 31]) await assert.rejects(() => report(n), /Invalid dashboard period/);
      assert.equal((await report(30)).length, 30);
      assert.deepEqual(await stats(), []);
      assert.deepEqual((await security()).logs, []);
      await db.exec("reset role");
    });

    // Stałe now() w transakcji. Strefa sesji różni się od polskiej.
    await db.exec(`
      begin;
      set local timezone = 'Pacific/Honolulu';
      create temporary table dates as
        select (now() at time zone 'Europe/Warsaw')::date as today;
      create temporary table bounds as
        select (today - 6)::timestamp at time zone 'Europe/Warsaw' as first_day,
               today::timestamp at time zone 'Europe/Warsaw' as midnight,
               (today + 1)::timestamp at time zone 'Europe/Warsaw' as tomorrow
        from dates;
    `);
    const dates = (await db.query(`
      select (today - n)::text as day from dates, generate_series(6,0,-1) as n order by n desc
    `)).rows.map(row => row.day);
    const empty = dates.map(date => ({ date, users: 0, conversations: 0, usage: [] }));
    await db.exec("set local role service_role");
    assert.deepEqual(await dashboard(), empty);
    await db.exec("reset role");

    await db.exec(`
      insert into auth.users select '${user}', first_day, null from bounds;
      insert into auth.users select '${admin}', first_day - interval '1 ms', null from bounds;
      insert into auth.users select gen_random_uuid(), midnight, now() from bounds;
      insert into public.conversations select '${user}', first_day - interval '1 ms' from bounds;
      insert into public.conversations select '${user}', midnight from bounds, generate_series(1,2);
      insert into public.api_usage(user_id, endpoint, created_at, model, input_tokens, output_tokens)
        select '${user}'::uuid, 'test', first_day - interval '1 ms', 'old', 9000, 9000 from bounds union all
        select '${user}', 'test', first_day, 'first', null, 2 from bounds union all
        select '${user}', 'test', midnight - interval '1 ms', 'yesterday', 3, 5 from bounds union all
        select '${user}', 'test', midnight, 'today', 7, null from bounds union all
        select '${user}', 'test', midnight, null, null, null from bounds union all
        select '${user}', 'test', tomorrow, 'tomorrow', 9000, 9000 from bounds;
      insert into public.api_usage(user_id, endpoint, created_at, model, input_tokens, output_tokens)
        select '${user}', 'test', midnight, 'today', 1, 2 from bounds, generate_series(1,1100);
      insert into public.security_events(user_id, created_at, kind, reason)
        select '${user}', first_day - interval '10 days', kind, 'Odmowa'
        from bounds, unnest(array['odrzucone wejście', 'odrzucony dokument', 'zatrzymana odpowiedź',
          'limit godzinowy', 'limit dzienny', 'brak dostępu']) as kind;
      set local role service_role;
      insert into public.security_events(user_id, user_email, target_user_id, target_email, kind, reason)
        values ('${admin}', 'admin@example.test', '${user}', 'target@example.test', 'blokada konta', 'Zablokowano konto.');
    `);
    await t.test("Siedem polskich dni, puste dni, granice okresu, modele i brakujące tokeny", async () => {
      const expected = structuredClone(empty);
      expected[0].users = 1;
      expected[0].usage = [{ model: "first", input_tokens: 0, output_tokens: 2, unknown_usage: 1, metered_calls: 0 }];
      expected[5].usage = [{ model: "yesterday", input_tokens: 3, output_tokens: 5, unknown_usage: 0, metered_calls: 1 }];
      expected[6].conversations = 2;
      expected[6].usage = [
        { model: "today", input_tokens: 1107, output_tokens: 2200, unknown_usage: 1, metered_calls: 1100 },
        { model: null, input_tokens: 0, output_tokens: 0, unknown_usage: 1, metered_calls: 0 },
      ];
      assert.deepEqual(await dashboard(), expected);
      assert.deepEqual(await report(7), expected);
      assert.deepEqual((await report(30)).slice(-7), expected);
    });
    await t.test("Rozmowy i odmowy z całej historii, poprawne sumy ponad 1000 wierszy", async () => {
      const rows = await stats();
      assert.equal(rows.length, 2);
      assert.deepEqual(rows.find(row => row.user_id === user), {
        user_id: user, conversations: 3, tokens_week: 3317, tokens_today: 3307,
        unknown_week: 3, unknown_today: 2, blocked_attempts: 6,
      });
      assert.deepEqual(rows.find(row => row.user_id === admin), {
        user_id: admin, conversations: 0, tokens_week: 0, tokens_today: 0,
        unknown_week: 0, unknown_today: 0, blocked_attempts: 0,
      });
    });
    await t.test("Osobne dane obu kont w audycie, nadal działają ranking i alerty", async () => {
      const { logs, ranking, token_alerts } = await security();
      assert.equal(logs[0].user_id, admin);
      assert.equal(logs[0].user_email, "admin@example.test");
      assert.equal(logs[0].target_user_id, user);
      assert.equal(logs[0].target_email, "target@example.test");
      assert.ok(logs[0].created_at);
      assert.equal(logs[1].target_user_id, null);
      assert.equal(ranking[0].total_tokens, 3307);
      assert.equal(token_alerts[0].user_id, user);
    });
    await t.test("Niezależna kontrola z SQL Editor daje te same liczby co panel", async () => {
      await db.exec("reset role");
      const { rows } = await db.query(check);
      assert.deepEqual(rows.map(row => row.dni), [7, 30]);
      for (const row of rows) {
        const { total } = summarizeDashboard(await report(row.dni), row.dni);
        assert.equal(Number(row.nowe_konta), total.users);
        assert.equal(Number(row.rozmowy), total.conversations);
        assert.equal(Number(row.tokeny), total.tokens);
        assert.equal(Number(row.wejscie), total.inputTokens);
        assert.equal(Number(row.wyjscie), total.outputTokens);
        assert.equal(Number(row.niepelne), total.unknown);
        assert.equal(Number(row.bez_wyceny), total.unpriced);
        assert.equal(row.koszt_usd, null);
        assert.equal(total.cost, null);
      }
      assert.equal(Number(rows[0].tokeny), 3317);
      assert.equal(Number(rows[0].niepelne), 3);
      assert.equal(Number(rows[0].bez_wyceny), 1104);
      assert.equal(Number(rows[1].tokeny), 21317);
      assert.equal(Number(rows[1].nowe_konta), 2);
      assert.equal(Number(rows[1].rozmowy), 3);
    });

    await t.test("Granice 30 dni w Warszawie, zerowe rezerwacje i kwoty obu okresów w SQL Editor", async () => {
      await db.exec(`
        reset role;
        truncate public.api_usage;
        insert into public.api_usage(user_id, endpoint, created_at, model, input_tokens, output_tokens)
          select '${user}'::uuid, 'test', (today - 29)::timestamp at time zone 'Europe/Warsaw', 'google/gemini-3.8-flash', 1000000, 1000000 from dates union all
          select '${user}', 'test', ((today - 29)::timestamp at time zone 'Europe/Warsaw') - interval '1 ms', 'outside', 1, 1 from dates union all
          select '${user}', 'test', midnight, 'google/gemini-3.8-flash-20260902', 1000000, 1000000 from bounds union all
          select '${user}', 'test', midnight, 'google/gemini-3.1-flash-image-preview', 1000000, 1000000 from bounds union all
          select '${user}', 'test', midnight, 'openai/text-embedding-3-small', 1000000, 0 from bounds union all
          select '${user}', 'test', midnight, null, 0, 0 from bounds;
      `);
      for (const row of (await db.query(check)).rows) {
        const { days, total } = summarizeDashboard(await report(row.dni), row.dni);
        assert.equal(days.length, row.dni);
        assert.equal(total.tokens, row.dni === 7 ? 5000000 : 7000000);
        assert.equal(total.unpriced, 0);
        assert.equal(Number(row.bez_wyceny), 0);
        assert.equal(Number(row.koszt_usd), row.dni === 7 ? 65.02 : 69.52);
        assert.equal(total.cost, Number(row.koszt_usd));
      }
    });
    await db.exec("rollback");
  } finally { await db.close(); }
});
