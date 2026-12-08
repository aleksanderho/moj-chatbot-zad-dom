import test from "node:test";
import assert from "node:assert/strict";
import { createSecurityDatabase } from "./fixtures/security-database.mjs";

const user = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222";
test("SQL: dzienne tokeny, polska północ, deduplikacja, panel i uprawnienia", async t => {
  const db = await createSecurityDatabase();
  try {
    const reserve = async (id = user, hourly = 50, daily = 10000, existing = null) => (await db.query("select public.reserve_api_usage($1, 'ola@example.test', '/api/agent', 'test/model', $2, $3, $4) result", [id, hourly, daily, existing])).rows[0].result;
    const event = async (kind = "limit dzienny", id = user) => db.query("select public.record_security_event($1, 'ola@example.test', $2, 'Stały powód')", [id, kind]);
    await t.test("RLS bez polityk, funkcje i tabele niedostępne dla publicznych ról", async () => {
      for (const role of ["anon", "authenticated"]) {
        await db.exec(`set role ${role}`);
        await assert.rejects(() => reserve(), /permission denied/);
        await assert.rejects(() => event(), /permission denied/);
        await assert.rejects(() => db.query("select public.security_dashboard()"), /permission denied/);
        await assert.rejects(() => db.query("select public.security_dashboard(10000)"), /permission denied/);
        await assert.rejects(() => db.query("select * from public.warsaw_day_bounds(now())"), /permission denied/);
        for (const table of ["api_usage", "security_events"]) {
          for (const sql of [`select * from public.${table}`, `insert into public.${table} default values`, `update public.${table} set user_email='forged@example.test'`, `delete from public.${table}`]) {
            await assert.rejects(() => db.query(sql), /permission denied/);
          }
        }
        await db.exec("reset role");
      }
      assert.equal((await db.query("select count(*)::int n from pg_policies where tablename in ('api_usage', 'security_events')")).rows[0].n, 0);
      assert.equal((await db.query("select count(*)::int n from pg_class where relname in ('api_usage', 'security_events') and relrowsecurity")).rows[0].n, 2);
    });
    await db.exec("set role service_role");
    await t.test("Europe/Warsaw: zima, lato i doby 23/25 godzin", async () => {
      for (const [at, start, end, hours] of [
        ["2026-12-08T12:00Z", "2026-12-07T23:00:00.000Z", "2026-12-08T23:00:00.000Z", 24],
        ["2026-07-08T12:00Z", "2026-07-07T22:00:00.000Z", "2026-07-08T22:00:00.000Z", 24],
        ["2026-03-29T12:00Z", "2026-03-28T23:00:00.000Z", "2026-03-29T22:00:00.000Z", 23],
        ["2026-10-25T12:00Z", "2026-10-24T22:00:00.000Z", "2026-10-25T23:00:00.000Z", 25],
      ]) {
        const { starts_at, resets_at } = (await db.query("select * from public.warsaw_day_bounds($1)", [at])).rows[0];
        assert.equal(starts_at.toISOString(), start); assert.equal(resets_at.toISOString(), end);
        assert.equal((resets_at - starts_at) / 3600000, hours);
      }
    });
    await t.test("9999 + 1 token, oddzielni użytkownicy, aktualizacja tego samego wiersza", async () => {
      const first = await reserve();
      assert.equal(first.allowed, true);
      assert.equal((await reserve(user, 50, 10000, first.usage_id)).usage_id, first.usage_id);
      assert.equal((await db.query("select count(*)::int n from public.api_usage")).rows[0].n, 1);
      await db.query("update public.api_usage set input_tokens=9000, output_tokens=999 where id=$1", [first.usage_id]);
      const second = await reserve(); assert.equal(second.allowed, true);
      await db.query("update public.api_usage set output_tokens=1 where id=$1", [second.usage_id]);
      const blocked = await reserve();
      assert.equal(blocked.allowed, false); assert.equal(blocked.kind, "limit dzienny");
      assert.ok(blocked.retry_after_seconds > 0);
      assert.equal(new Intl.DateTimeFormat("pl", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(blocked.resets_at)), "00:00");
      assert.equal((await reserve(other)).allowed, true);
      await assert.rejects(() => reserve(other, 50, 10000, first.usage_id), /Invalid usage reservation/);
      assert.equal((await reserve(user, 50, 10001)).allowed, true);
    });
    await t.test("tokeny sprzed północy nie obciążają dnia; godzina działa osobno", async () => {
      await db.exec("delete from public.api_usage; delete from public.security_events");
      await db.query("insert into public.api_usage(user_id, endpoint, created_at, input_tokens) select $1, 'test', starts_at - interval '1 millisecond', 999999 from public.warsaw_day_bounds(now())", [user]);
      const first = await reserve(user, 50); assert.equal(first.allowed, true);
      await db.query("delete from public.api_usage where id<>$1", [first.usage_id]);
      const hourly = await reserve(user, 1);
      assert.equal(hourly.kind, "limit godzinowy");
      await db.query("update public.api_usage set created_at=clock_timestamp()-interval '61 minutes' where id=$1", [first.usage_id]);
      assert.equal((await reserve(user, 1)).allowed, true);
    });
    await t.test("10 minut osobno dla osoby i rodzaju, inne zdarzenia bez deduplikacji", async () => {
      await db.exec("delete from public.security_events");
      await Promise.all(Array.from({ length: 10 }, () => event()));
      await event("limit godzinowy"); await event("limit dzienny", other);
      await event("odrzucone wejście"); await event("odrzucone wejście");
      assert.equal((await db.query("select count(*)::int n from public.security_events")).rows[0].n, 5);
      await db.query("update public.security_events set created_at=clock_timestamp()-interval '10 minutes 1 second' where user_id=$1 and kind='limit dzienny'", [user]);
      await event();
      assert.equal((await db.query("select count(*)::int n from public.security_events")).rows[0].n, 6);
    });
    await t.test("panel: 50 najnowszych, alert spoza ostatnich 50, ranking ponad 1000 wierszy", async () => {
      await db.exec("delete from public.api_usage; delete from public.security_events");
      await event();
      await db.query("insert into public.security_events(user_id, kind, reason) select $1, 'odrzucone wejście', 'Stały powód' from generate_series(1,60)", [user]);
      await db.query("insert into public.api_usage(user_id, user_email, endpoint, input_tokens, output_tokens) select $1, 'ola@example.test', 'test', 3, 2 from generate_series(1,1100)", [user]);
      await db.query("insert into public.api_usage(user_id, endpoint, input_tokens, output_tokens) values ($1,'test',6000,3), ($1,'test',null,null)", [other]);
      const dashboard = (await db.query("select public.security_dashboard() result")).rows[0].result;
      assert.equal(dashboard.logs.length, 50); assert.equal(dashboard.alerts.length, 1);
      assert.equal(dashboard.ranking[0].user_id, other); assert.equal(dashboard.ranking[0].total_tokens, 6003);
      assert.equal(dashboard.ranking[0].unknown_usage, 1);
      assert.equal(dashboard.ranking[1].total_tokens, 5500);
    });
    await t.test("alert 80%: dokładny próg, zmieniony limit, wczoraj i użytkownik poza top 20", async () => {
      await db.exec("delete from public.api_usage; delete from public.security_events");
      const dashboard = async (limit = 10000) => (await db.query("select public.security_dashboard($1) result", [limit])).rows[0].result;
      await db.query("insert into public.api_usage(user_id, endpoint, input_tokens, output_tokens) values ($1, 'test', 7000, 999)", [user]);
      assert.equal((await dashboard()).token_alerts.length, 0);
      await db.query("update public.api_usage set output_tokens=1000 where user_id=$1", [user]);
      assert.equal((await dashboard()).token_alerts[0].total_tokens, 8000);
      assert.equal((await dashboard(20000)).token_alerts.length, 0);
      assert.equal((await dashboard(10001)).token_alerts.length, 0);
      await db.query(`insert into public.api_usage(user_id, endpoint, input_tokens, created_at)
        select $1, 'yesterday', 100000, starts_at - interval '1 millisecond' from public.warsaw_day_bounds(now())`, [other]);
      for (let i = 0; i < 21; i++) {
        await db.query("insert into public.api_usage(user_id, endpoint, input_tokens) values ($1, 'test', 9000)", [`33333333-3333-4333-8333-${String(i).padStart(12, "0")}`]);
      }
      const result = await dashboard();
      assert.equal(result.daily_token_limit, 10000);
      assert.ok(Date.parse(result.generated_at) >= Date.parse(result.starts_at));
      assert.ok(Date.parse(result.generated_at) < Date.parse(result.resets_at));
      assert.equal(result.ranking.length, 20);
      assert.ok(!result.ranking.some(row => row.user_id === user));
      assert.equal(result.token_alerts.length, 22);
      assert.ok(result.token_alerts.some(row => row.user_id === user));
      assert.ok(!result.token_alerts.some(row => row.user_id === other));
      assert.equal(result.logs.length, 0, "Alert nie wymaga odrzuconego żądania ani dopisywania logu");
      await assert.rejects(() => dashboard(0), /Invalid daily limit/);
    });
  } finally { await db.close(); }
});
